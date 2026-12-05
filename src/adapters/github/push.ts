// Pushes an agent's local commits to a branch with plain git, never with
// force. Each commit is recreated with the message core chose and the
// factory's identity as author and committer; its tree stays the same.
//
// The checkout is the agent's: its hooks and config may be planted. So the
// push happens from a fresh bare repository that fetches the run's commits
// from the checkout, with no hooks, no global or system config and an
// explicit remote URL. The token reaches git only there, through env-only
// config, never through argv.

import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type {
  CommitPush,
  CommitToPush,
  GitIdentity,
} from "../../core/ports.js";

const exec = promisify(execFile);

export type PushTarget = {
  token: string;
  /** Repository URL to push to. */
  remoteUrl: string;
};

type Git = (args: string[], env?: Record<string, string>) => Promise<string>;

// Git in `repo`, reading no config but the repository's own and running no
// hooks.
const isolatedGit =
  (repo: string, hooks: string): Git =>
  async (args, env = {}) => {
    const { stdout } = await exec(
      "git",
      ["-c", `core.hooksPath=${hooks}`, ...args],
      {
        cwd: repo,
        env: {
          ...process.env,
          // Stryker disable next-line StringLiteral: git reads an empty value as false, the same as "0"
          GIT_TERMINAL_PROMPT: "0",
          GIT_CONFIG_NOSYSTEM: "1",
          // Stryker disable next-line StringLiteral: git reads an empty GIT_CONFIG_GLOBAL as no global config, the same as /dev/null
          GIT_CONFIG_GLOBAL: "/dev/null",
          ...env,
        },
      }
    );
    return stdout.trim();
  };

// A bare repository in `root` holding the run's commits and nothing of the
// checkout's config. The expected head comes along as an ancestor of `tip`.
const cleanRepository = async (
  root: string,
  { workdir, tip }: { workdir: string; tip: string }
): Promise<Git> => {
  const hooks = path.join(root, "no-hooks");
  await mkdir(hooks);
  const git = isolatedGit(root, hooks);
  await git(["init", "-q", "--bare"]);
  await git([
    "-c",
    "uploadpack.allowAnySHA1InWant=true",
    "fetch",
    "-q",
    "--no-tags",
    workdir,
    tip,
  ]);
  return git;
};

// Throws unless the commits are exactly the line from `base` to `tip`.
const requireLine = async (
  git: Git,
  { base, tip, commits }: { base: string; tip: string; commits: CommitToPush[] }
) => {
  const line = (await git(["rev-list", "--reverse", `${base}..${tip}`])).split(
    "\n"
  );
  const named = commits.map((commit) => commit.sha);
  if (line.join(" ") !== named.join(" ")) {
    throw new Error(
      `The commits to push are not a line on ${base}: git has ` +
        `[${line.join(", ")}], the run names [${named.join(", ")}].`
    );
  }
};

// Recreates the commits on `base` with their messages and the author;
// returns the new tip.
const recreate = async (
  git: Git,
  base: string,
  { commits, author }: { commits: CommitToPush[]; author: GitIdentity }
): Promise<string> => {
  const identity = {
    GIT_AUTHOR_NAME: author.name,
    GIT_AUTHOR_EMAIL: author.email,
    GIT_COMMITTER_NAME: author.name,
    GIT_COMMITTER_EMAIL: author.email,
  };
  let parent = base;
  for (const { sha, message } of commits) {
    const tree = await git(["rev-parse", `${sha}^{tree}`]);
    parent = await git(
      ["commit-tree", tree, "-p", parent, "-m", message],
      identity
    );
  }
  return parent;
};

export const pushCommits = async (
  { token, remoteUrl }: PushTarget,
  { workdir, branch, expectedHead, commits, author }: CommitPush
): Promise<void> => {
  const [first, ...rest] = commits;
  if (!first) return;
  const last = rest.at(-1) ?? first;
  // Stryker disable next-line StringLiteral: the prefix only names the directory for a human looking in tmp; it is removed when the push ends
  const root = await mkdtemp(path.join(tmpdir(), "factory-push-"));
  try {
    const git = await cleanRepository(root, { workdir, tip: last.sha });
    // A new branch starts at the parent of the run's first commit.
    const base = expectedHead ?? (await git(["rev-parse", `${first.sha}^`]));
    await requireLine(git, { base, tip: last.sha, commits });
    const tip = await recreate(git, base, { commits, author });
    const basic = Buffer.from(`x-access-token:${token}`).toString("base64");
    // No --force: git refuses if the branch moved past expectedHead. A new
    // branch has a name no earlier run used, so nothing is there to refuse.
    await git(["push", "-q", remoteUrl, `${tip}:refs/heads/${branch}`], {
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_KEY_0: "http.extraheader",
      GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${basic}`,
    });
  } finally {
    await rm(root, { recursive: true });
  }
};
