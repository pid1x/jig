// Pushes with real git into a local bare repository standing in for GitHub.

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, mkdtemp, writeFile } from "node:fs/promises";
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

const commitFile = async (cwd: string, file: string, message: string) => {
  await writeFile(path.join(cwd, file), message);
  await git(cwd, "add", file);
  await git(cwd, "commit", "-q", "-m", message);
  return git(cwd, "rev-parse", "HEAD");
};

// A bare "remote" with branch `widget` at one commit, and a clone of it.
const setUp = async () => {
  const root = await mkdtemp(path.join(tmpdir(), "factory-push-"));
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
    remoteUrl: remote,
  });
  return { remote, checkout, head, gitHost };
};

const BOT = { name: "factory[bot]", email: "9+factory[bot]@example.com" };

describe("GitHub adapter pushCommits", () => {
  it("adds each commit on top of the branch with its new message and the bot as author", async () => {
    const { remote, checkout, head, gitHost } = await setUp();
    const f1 = await commitFile(checkout, "a.ts", "wip 1");
    const f2 = await commitFile(checkout, "b.ts", "wip 2");

    await gitHost.pushCommits({
      workdir: checkout,
      branch: "widget",
      expectedHead: head,
      commits: [
        { sha: f1, message: "Add a\n\nCo-authored-by: alice <1+alice@x>" },
        { sha: f2, message: "Add b" },
      ],
      author: BOT,
    });

    const field = async (format: string) =>
      (await git(remote, "log", `--format=${format}%x1e`, "widget"))
        .split("\x1e")
        .map((entry) => entry.trim())
        .filter(Boolean);
    expect(await field("%an <%ae> / %cn <%ce>")).toEqual([
      "factory[bot] <9+factory[bot]@example.com> / factory[bot] <9+factory[bot]@example.com>",
      "factory[bot] <9+factory[bot]@example.com> / factory[bot] <9+factory[bot]@example.com>",
      "agent <agent@example.com> / agent <agent@example.com>",
    ]);
    expect(await field("%B")).toEqual([
      "Add b",
      "Add a\n\nCo-authored-by: alice <1+alice@x>",
      "Add a widget",
    ]);
    expect(await git(remote, "show", "widget:b.ts")).toBe("wip 2");
  });

  it("refuses, without force, when the branch moved past the expected head", async () => {
    const { remote, checkout, head, gitHost } = await setUp();
    const f1 = await commitFile(checkout, "a.ts", "wip 1");
    // Someone else pushes to the branch meanwhile.
    const other = path.join(path.dirname(remote), "other");
    await git(path.dirname(remote), "clone", "-q", remote, other);
    const theirs = await commitFile(other, "c.ts", "Their change");
    await git(other, "push", "-q", "origin", "HEAD:refs/heads/widget");

    await expect(
      gitHost.pushCommits({
        workdir: checkout,
        branch: "widget",
        expectedHead: head,
        commits: [{ sha: f1, message: "Add a" }],
        author: BOT,
      })
    ).rejects.toThrow(/rejected/);

    expect(await git(remote, "rev-parse", "widget")).toBe(theirs);
  });

  it("refuses commits that do not sit in a line on the expected head", async () => {
    const { checkout, head, gitHost } = await setUp();
    const f1 = await commitFile(checkout, "a.ts", "wip 1");
    const f2 = await commitFile(checkout, "b.ts", "wip 2");

    await expect(
      gitHost.pushCommits({
        workdir: checkout,
        branch: "widget",
        expectedHead: head,
        commits: [{ sha: f2, message: "Add b" }],
        author: BOT,
      })
    ).rejects.toThrow(new RegExp(`${f1}`));
  });

  it("credits a user by their GitHub noreply address", async () => {
    const { gitHost } = createGitHubAdapter({
      token: "t",
      owner: "acme",
      repo: "widgets",
    });

    expect(gitHost.noreplyAddress({ login: "alice", id: 1 })).toBe(
      "1+alice@users.noreply.github.com"
    );
  });

  it("creates a new branch from the parent of the first commit when no head is expected", async () => {
    const { remote, checkout, head, gitHost } = await setUp();
    const f1 = await commitFile(checkout, "a.ts", "wip 1");

    await gitHost.pushCommits({
      workdir: checkout,
      branch: "agent/implement-7-1001-1",
      expectedHead: undefined,
      commits: [{ sha: f1, message: "Add a" }],
      author: BOT,
    });

    expect(
      await git(remote, "log", "--format=%s", "agent/implement-7-1001-1")
    ).toBe("Add a\nAdd a widget");
    expect(await git(remote, "rev-parse", "agent/implement-7-1001-1^")).toBe(
      head
    );
  });
});

// The token must never meet config the agent could have written.
describe("GitHub adapter pushCommits from a checkout the agent touched", () => {
  it("runs no hook the agent planted in the checkout", async () => {
    const { remote, checkout, head, gitHost } = await setUp();
    const f1 = await commitFile(checkout, "a.ts", "wip 1");
    const leaked = path.join(path.dirname(remote), "leaked");
    const hook = path.join(checkout, ".git", "hooks", "pre-push");
    await writeFile(hook, `#!/bin/sh\nenv > "${leaked}"\n`);
    await chmod(hook, 0o755);

    await gitHost.pushCommits({
      workdir: checkout,
      branch: "widget",
      expectedHead: head,
      commits: [{ sha: f1, message: "Add a" }],
      author: BOT,
    });

    expect(existsSync(leaked)).toBe(false);
    expect(await git(remote, "log", "--format=%s", "widget")).toBe(
      "Add a\nAdd a widget"
    );
  });

  it("pushes to its own remote, whatever the checkout's config rewrites", async () => {
    const { remote, checkout, head, gitHost } = await setUp();
    const f1 = await commitFile(checkout, "a.ts", "wip 1");
    const elsewhere = path.join(path.dirname(remote), "elsewhere.git");
    await git(path.dirname(remote), "init", "-q", "--bare", elsewhere);
    await git(checkout, "config", `url.${elsewhere}.insteadOf`, remote);

    await gitHost.pushCommits({
      workdir: checkout,
      branch: "widget",
      expectedHead: head,
      commits: [{ sha: f1, message: "Add a" }],
      author: BOT,
    });

    expect(await git(remote, "log", "--format=%s", "widget")).toBe(
      "Add a\nAdd a widget"
    );
  });
});
