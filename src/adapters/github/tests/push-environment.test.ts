// What pushCommits takes from the runner's environment: no git config but
// the clean repository's own, the token only in its own header, and nothing
// left behind in tmp.

import { mkdtemp, readdir, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createGitHubAdapter } from "../index.js";
import { BOT, commitFile, git, setUp } from "./push-setup.js";

afterEach(() => {
  vi.unstubAllEnvs();
});

// Pushes one new commit on `widget` and returns where the branch ended up.
const pushOneCommit = async (env: (root: string, remote: string) => void) => {
  const { root, remote, checkout, head, gitHost } = await setUp();
  const elsewhere = path.join(root, "elsewhere.git");
  await git(root, "init", "-q", "--bare", elsewhere);
  const f1 = await commitFile(checkout, "a.ts", "wip 1");
  env(root, remote);
  const rewrite = `[url "${elsewhere}"]\n\tpushInsteadOf = ${remote}\n`;
  await writeFile(path.join(root, ".gitconfig"), rewrite);
  await gitHost.pushCommits({
    workdir: checkout,
    branch: "widget",
    expectedHead: head,
    commits: [{ sha: f1, message: "Add a" }],
    author: BOT,
  });
  vi.unstubAllEnvs();
  return git(remote, "log", "--format=%s", "widget");
};

describe("GitHub adapter pushCommits in the runner's environment", () => {
  it("ignores the system git config", async () => {
    const log = await pushOneCommit((root) => {
      vi.stubEnv("GIT_CONFIG_SYSTEM", path.join(root, ".gitconfig"));
    });

    expect(log).toBe("Add a\nAdd a widget");
  });

  it("ignores the user's global git config", async () => {
    const log = await pushOneCommit((root) => {
      vi.stubEnv("HOME", root);
      vi.stubEnv("XDG_CONFIG_HOME", root);
      vi.stubEnv("GIT_CONFIG_GLOBAL", path.join(root, ".gitconfig"));
    });

    expect(log).toBe("Add a\nAdd a widget");
  });

  it("leaves nothing behind in tmp", async () => {
    const tmp = await mkdtemp(path.join(tmpdir(), "factory-tmp-"));

    await pushOneCommit(() => vi.stubEnv("TMPDIR", tmp));

    expect(await readdir(tmp)).toEqual([]);
  });

  it("pushes to the repository on github.com by default", async () => {
    const { remote, checkout, head } = await setUp();
    const f1 = await commitFile(checkout, "a.ts", "wip 1");
    const github = "https://github.com/acme/widgets.git";
    vi.stubEnv("GIT_CONFIG_PARAMETERS", `'url.${remote}.insteadOf=${github}'`);
    const { gitHost } = createGitHubAdapter({
      token: "test-token",
      owner: "acme",
      repo: "widgets",
    });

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

  it("sends the token as basic auth and never prompts for it", async () => {
    const auth: (string | undefined)[] = [];
    const server = createServer((request, response) => {
      auth.push(request.headers.authorization);
      response.writeHead(401, { "www-authenticate": 'Basic realm="git"' });
      response.end();
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve)
    );
    const { port } = server.address() as AddressInfo;
    const url = `http://127.0.0.1:${port}/acme/widgets.git`;
    const { checkout, head, gitHost } = await setUp(url);
    const f1 = await commitFile(checkout, "a.ts", "wip 1");
    vi.stubEnv("GIT_ASKPASS", undefined);
    vi.stubEnv("SSH_ASKPASS", undefined);

    const push = gitHost.pushCommits({
      workdir: checkout,
      branch: "widget",
      expectedHead: head,
      commits: [{ sha: f1, message: "Add a" }],
      author: BOT,
    });

    await expect(push).rejects.toThrow(/terminal prompts disabled/);
    server.close();
    const basic = Buffer.from("x-access-token:test-token").toString("base64");
    expect(auth[0]).toBe(`basic ${basic}`);
  });
});
