// Lists what a checkout holds beyond its commits, with plain git status:
// tracked changes, staged or not, and untracked files git does not ignore.
// Renames are listed as both paths.

import { execFile } from "node:child_process";
import { promisify } from "node:util";

const exec = promisify(execFile);

// Each entry is "XY path": two status letters and a space before the path.
const STATUS_WIDTH = 3;

export const uncommittedPaths = async (workdir: string): Promise<string[]> => {
  const { stdout } = await exec(
    "git",
    ["status", "--porcelain", "-z", "--no-renames", "--untracked-files=all"],
    { cwd: workdir }
  );
  return stdout
    .split("\0")
    .filter((entry) => entry !== "")
    .map((entry) => entry.slice(STATUS_WIDTH));
};
