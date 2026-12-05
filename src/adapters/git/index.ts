// The checkout port on top of the git CLI: the local clone the agent works
// in. The agent may have changed anything in it, hooks and config included,
// so git runs with hooks off, and the token goes only to the configured
// remote URL, never into the clone's config or a command line.

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { z } from "zod";
import type { Checkout } from "../../core/ports.js";

const run = promisify(execFile);

export type GitCheckoutOptions = {
  workdir: string;
  /** Shell command that runs the consumer's checks, e.g. `npm run check`. */
  checkCommand: string;
  /** Where pushes go, e.g. https://github.com/acme/widgets.git */
  remoteUrl: string;
  /** Installation token of the factory's GitHub App; omit for local remotes. */
  token?: string;
};

// Hooks the agent planted must not run with the token in reach.
const NO_HOOKS = ["-c", "core.hooksPath=/dev/null"];

// What execFile attaches to the error of a command that exited non-zero.
const failedCommandSchema = z.object({
  stdout: z.string().catch(""),
  stderr: z.string().catch(""),
});

const MAX_BUFFER = 64 * 1024 * 1024;

// Passes the token as an auth header scoped to the remote's URL, through
// git's env config, so it never shows in `ps` or `.git/config`. A rewrite
// of the URL by the clone's config (url.*.insteadOf) loses the header.
const authEnv = (
  remoteUrl: string,
  token: string | undefined
): Record<string, string> => {
  if (token === undefined) return {};
  const basic = Buffer.from(`x-access-token:${token}`).toString("base64");
  return {
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: `http.${new URL(remoteUrl).origin}/.extraheader`,
    GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${basic}`,
  };
};

type Git = (args: string[], env?: Record<string, string>) => Promise<string>;

const gitIn =
  (workdir: string): Git =>
  async (args, env = {}) => {
    const { stdout } = await run("git", [...NO_HOOKS, ...args], {
      cwd: workdir,
      env: { ...process.env, ...env },
      maxBuffer: MAX_BUFFER,
    });
    return stdout.trim();
  };

const runChecks = async (workdir: string, checkCommand: string) => {
  try {
    const { stdout, stderr } = await run("sh", ["-c", checkCommand], {
      cwd: workdir,
      maxBuffer: MAX_BUFFER,
    });
    return { passed: true, output: `${stdout}${stderr}` };
  } catch (error) {
    const failed = failedCommandSchema.safeParse(error);
    const output = failed.success
      ? `${failed.data.stdout}${failed.data.stderr}`
      : String(error);
    return { passed: false, output };
  }
};

// Rewrites only the run's own commits, which nobody has seen yet. The
// trailers reach git through the env, never through a shell string.
const addTrailers = async (git: Git, base: string, trailers: string[]) => {
  if (trailers.length === 0) return;
  const flags = trailers.map((_t, i) => `--trailer "$FACTORY_TRAILER_${i}"`);
  const env = Object.fromEntries(
    trailers.map((trailer, i) => [`FACTORY_TRAILER_${i}`, trailer])
  );
  const amend = `git ${NO_HOOKS.join(" ")} commit --amend --no-edit --no-verify ${flags.join(" ")}`;
  await git(["rebase", "--exec", amend, base], env);
};

export const createGitCheckout = ({
  workdir,
  checkCommand,
  remoteUrl,
  token,
}: GitCheckoutOptions): Checkout => {
  const git = gitIn(workdir);
  return {
    head: () => git(["rev-parse", "HEAD"]),
    runChecks: () => runChecks(workdir, checkCommand),
    async push({ branch, base, trailers }) {
      await addTrailers(git, base, trailers);
      // No --force: a push that is not a fast-forward is rejected and throws.
      await git(
        ["push", "--no-verify", remoteUrl, `HEAD:refs/heads/${branch}`],
        authEnv(remoteUrl, token)
      );
    },
  };
};
