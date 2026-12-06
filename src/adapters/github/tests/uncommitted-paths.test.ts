// Reads what a checkout holds beyond its commits with real git in a
// throwaway repository.

import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { createGitHubAdapter } from "../index.js";

const exec = promisify(execFile);
const IDENTITY = {
  GIT_AUTHOR_NAME: "agent",
  GIT_AUTHOR_EMAIL: "agent@example.com",
  GIT_COMMITTER_NAME: "agent",
  GIT_COMMITTER_EMAIL: "agent@example.com",
};
const git = async (cwd: string, ...args: string[]) =>
  (
    await exec("git", args, { cwd, env: { ...process.env, ...IDENTITY } })
  ).stdout.trim();

const setUp = async () => {
  const checkout = await mkdtemp(path.join(tmpdir(), "factory-uncommitted-"));
  await git(checkout, "init", "-q", "-b", "main");
  await writeFile(path.join(checkout, ".gitignore"), "dist/\n");
  await writeFile(path.join(checkout, "count.ts"), "export const a = 1;\n");
  await writeFile(path.join(checkout, "old.ts"), "export const b = 2;\n");
  await writeFile(path.join(checkout, "gone.ts"), "export const c = 3;\n");
  await git(checkout, "add", "-A");
  await git(checkout, "commit", "-q", "-m", "Start");
  const { gitHost } = createGitHubAdapter({
    token: "test-token",
    owner: "acme",
    repo: "widgets",
  });
  return { checkout, gitHost };
};

describe("GitHub adapter uncommittedPaths", () => {
  it("lists nothing for a checkout that holds only its commits", async () => {
    const { checkout, gitHost } = await setUp();

    expect(await gitHost.uncommittedPaths(checkout)).toEqual([]);
  });

  it("lists changed, staged, deleted, renamed and untracked paths, but not ignored ones", async () => {
    const { checkout, gitHost } = await setUp();
    await writeFile(path.join(checkout, "count.ts"), "export const a = 2;\n");
    await git(checkout, "mv", "old.ts", "new.ts");
    await rm(path.join(checkout, "gone.ts"));
    await mkdir(path.join(checkout, "notes"));
    await writeFile(path.join(checkout, "notes", "todo.txt"), "later\n");
    await mkdir(path.join(checkout, "dist"));
    await writeFile(path.join(checkout, "dist", "count.js"), "built\n");

    const paths = await gitHost.uncommittedPaths(checkout);

    expect([...paths].sort()).toEqual([
      "count.ts",
      "gone.ts",
      "new.ts",
      "notes/todo.txt",
      "old.ts",
    ]);
  });

  it("lists staged changes even if a replace ref swaps HEAD for a commit that holds them", async () => {
    const { checkout, gitHost } = await setUp();
    const head = await git(checkout, "rev-parse", "HEAD");
    await writeFile(path.join(checkout, "count.ts"), "export const a = 2;\n");
    await git(checkout, "add", "count.ts");
    await git(checkout, "commit", "-q", "-m", "Decoy");
    const decoy = await git(checkout, "rev-parse", "HEAD");
    await git(checkout, "reset", "-q", "--soft", head);
    await git(checkout, "replace", head, decoy);

    expect(await gitHost.uncommittedPaths(checkout)).toEqual(["count.ts"]);
  });

  it("rejects a directory that is not a git checkout", async () => {
    const { gitHost } = await setUp();
    const plain = await mkdtemp(path.join(tmpdir(), "factory-plain-"));

    await expect(gitHost.uncommittedPaths(plain)).rejects.toThrow(
      /not a git repository/
    );
  });
});
