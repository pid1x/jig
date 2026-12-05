// The git checkout against real git: a throwaway clone and a bare
// repository standing in for the git host.

import { execFile } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { createGitCheckout } from "./index.js";

const run = promisify(execFile);

const git = async (cwd: string, ...args: string[]) =>
  (await run("git", args, { cwd })).stdout.trim();

const TRAILER = "Co-authored-by: alice <101+alice@users.noreply.github.com>";

const setUp = async (checkCommand = "true") => {
  const root = await mkdtemp(path.join(tmpdir(), "factory-git-"));
  const remote = path.join(root, "remote.git");
  const work = path.join(root, "work");
  await run("git", ["init", "--bare", "--initial-branch=main", remote]);
  await run("git", ["init", "--initial-branch=main", work]);
  await git(work, "config", "user.name", "Factory Bot");
  await git(work, "config", "user.email", "bot@example.com");
  const commit = async (file: string, message: string) => {
    await writeFile(path.join(work, file), `${file}\n`);
    await git(work, "add", file);
    await git(work, "commit", "-m", message);
  };
  await commit("README.md", "Start");
  const checkout = createGitCheckout({
    workdir: work,
    checkCommand,
    remoteUrl: remote,
  });
  const messagesOn = async (branch: string) =>
    (await git(remote, "log", "--format=%B%x00", branch))
      .split("\0")
      .map((m) => m.trim())
      .filter((m) => m !== "");
  return { remote, work, checkout, commit, messagesOn };
};

describe("git checkout", () => {
  it("pushes the commits after the base to a new branch, each with the trailers", async () => {
    const { checkout, commit, messagesOn } = await setUp();
    const base = await checkout.head();
    await commit("test.ts", "Add a failing test");
    await commit("count.ts", "Count widgets");

    await checkout.push({
      branch: "agent/implement-21-1",
      base,
      trailers: [TRAILER],
    });

    expect(await messagesOn("agent/implement-21-1")).toEqual([
      `Count widgets\n\n${TRAILER}`,
      `Add a failing test\n\n${TRAILER}`,
      "Start",
    ]);
  });

  it("never force-pushes over a branch that moved on", async () => {
    const { checkout, commit, work } = await setUp();
    const base = await checkout.head();
    await commit("a.ts", "First attempt");
    await checkout.push({ branch: "taken", base, trailers: [] });
    await git(work, "reset", "--hard", base);
    await commit("b.ts", "Second attempt");

    await expect(
      checkout.push({ branch: "taken", base, trailers: [] })
    ).rejects.toThrow(/rejected/);
  });

  it("does not run hooks planted in the clone", async () => {
    const { checkout, commit, work } = await setUp();
    const base = await checkout.head();
    await commit("a.ts", "Work");
    await writeFile(
      path.join(work, ".git/hooks/pre-push"),
      "#!/bin/sh\nexit 1\n",
      {
        mode: 0o755,
      }
    );

    await expect(
      checkout.push({ branch: "hooked", base, trailers: [TRAILER] })
    ).resolves.toBeUndefined();
  });

  it("reports green and red checks with their output", async () => {
    const green = await setUp("echo all good");
    const red = await setUp("echo 'count.test.ts failed' >&2; exit 1");

    expect(await green.checkout.runChecks()).toEqual({
      passed: true,
      output: "all good\n",
    });
    expect(await red.checkout.runChecks()).toEqual({
      passed: false,
      output: "count.test.ts failed\n",
    });
  });
});
