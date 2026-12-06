// Reads the agent's checkout with plain git. The checkout is the agent's, so
// replace refs in it are ignored: one could make git show another commit's
// paths in place of the real ones.

import { execFile } from "node:child_process";
import { promisify } from "node:util";

const exec = promisify(execFile);

/** Runs git in the checkout and returns its stdout. */
export const readGit = async (
  workdir: string,
  args: string[]
): Promise<string> => {
  const { stdout } = await exec("git", ["--no-replace-objects", ...args], {
    cwd: workdir,
  });
  return stdout;
};
