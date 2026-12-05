// Pushes an agent's local commits to a branch with plain git, never with
// force. Each commit is recreated with the message core chose and the
// factory's identity as author and committer; its tree stays the same. The
// token reaches git through env-only config, never through argv.

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { CommitPush } from "../../core/ports.js";

const exec = promisify(execFile);

export type PushTarget = {
  token: string;
  /** Repository URL to push to. */
  remoteUrl: string;
};

const git = async (
  cwd: string,
  args: string[],
  env: Record<string, string> = {}
): Promise<string> => {
  const { stdout } = await exec("git", args, {
    cwd,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0", ...env },
  });
  return stdout.trim();
};

export const pushCommits = async (
  { token, remoteUrl }: PushTarget,
  { workdir, branch, expectedHead, commits, author }: CommitPush
): Promise<void> => {
  const [first] = commits;
  const last = commits.at(-1);
  if (!first || !last) return;
  // A new branch starts at the parent of the run's first commit.
  const base =
    expectedHead ?? (await git(workdir, ["rev-parse", `${first.sha}^`]));
  const line = (
    await git(workdir, ["rev-list", "--reverse", `${base}..${last.sha}`])
  ).split("\n");
  if (line.join(" ") !== commits.map((c) => c.sha).join(" ")) {
    throw new Error(
      `The commits to push are not a line on ${base}: git has ` +
        `[${line.join(", ")}], the run names [${commits.map((c) => c.sha).join(", ")}].`
    );
  }

  const identity = {
    GIT_AUTHOR_NAME: author.name,
    GIT_AUTHOR_EMAIL: author.email,
    GIT_COMMITTER_NAME: author.name,
    GIT_COMMITTER_EMAIL: author.email,
  };
  let parent = base;
  for (const { sha, message } of commits) {
    const tree = await git(workdir, ["rev-parse", `${sha}^{tree}`]);
    parent = await git(
      workdir,
      ["commit-tree", tree, "-p", parent, "-m", message],
      identity
    );
  }

  const basic = Buffer.from(`x-access-token:${token}`).toString("base64");
  // No --force: git refuses if the branch moved past expectedHead. A new
  // branch has a name no earlier run used, so nothing is there to refuse.
  await git(workdir, ["push", remoteUrl, `${parent}:refs/heads/${branch}`], {
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: "http.extraheader",
    GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${basic}`,
  });
};
