// A bare repository standing in for GitHub, and a clone of it, for the tests
// that push with real git.

import { execFile } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { createGitHubAdapter } from "../index.js";

const exec = promisify(execFile);
const IDENTITY = {
  GIT_AUTHOR_NAME: "agent",
  GIT_AUTHOR_EMAIL: "agent@example.com",
  GIT_COMMITTER_NAME: "agent",
  GIT_COMMITTER_EMAIL: "agent@example.com",
};

export const git = async (cwd: string, ...args: string[]) =>
  (
    await exec("git", args, { cwd, env: { ...process.env, ...IDENTITY } })
  ).stdout.trim();

export const commitFile = async (
  cwd: string,
  file: string,
  message: string
) => {
  await writeFile(path.join(cwd, file), message);
  await git(cwd, "add", file);
  await git(cwd, "commit", "-q", "-m", message);
  return git(cwd, "rev-parse", "HEAD");
};

export const BOT = {
  name: "factory[bot]",
  email: "9+factory[bot]@example.com",
};

// A bare "remote" with branch `widget` at one commit, and a clone of it.
export const setUp = async (remoteUrl?: string) => {
  const root = await mkdtemp(path.join(tmpdir(), "factory-push-test-"));
  const remote = path.join(root, "remote.git");
  const checkout = path.join(root, "checkout");
  await git(root, "init", "-q", "--bare", "-b", "widget", remote);
  await git(root, "clone", "-q", remote, checkout);
  const head = await commitFile(checkout, "widget.ts", "Add a widget");
  await git(checkout, "push", "-q", "origin", "HEAD:refs/heads/widget");
  const { gitHost } = createGitHubAdapter({
    token: "test-token",
    owner: "acme",
    repo: "widgets",
    remoteUrl: remoteUrl ?? remote,
  });
  return { root, remote, checkout, head, gitHost };
};
