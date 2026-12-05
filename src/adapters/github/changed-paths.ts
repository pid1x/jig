// Lists the paths local commits touch, with plain git in the checkout. Each
// commit is read on its own, so a change undone by a later commit still
// counts; renames are listed as both paths.

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { ChangedPathsRequest } from "../../core/ports.js";

const exec = promisify(execFile);

const pathsOf = async (workdir: string, sha: string): Promise<string[]> => {
  const args = ["diff-tree", "-r", "-z", "--root", "--no-commit-id"];
  const { stdout } = await exec(
    "git",
    [...args, "--name-only", "--no-renames", sha],
    { cwd: workdir }
  );
  return stdout.split("\0").filter((path) => path !== "");
};

export const changedPaths = async ({
  workdir,
  commits,
}: ChangedPathsRequest): Promise<string[]> => {
  const perCommit = await Promise.all(
    commits.map((sha) => pathsOf(workdir, sha))
  );
  return [...new Set(perCommit.flat())];
};
