import { describe, expect, it } from "vitest";
import { BODY, NOW, startCli, type CliRun } from "./harness.js";

const COMMITS = [{ sha: "c1", message: "Count widgets" }];

const IDENTITY = {
  FACTORY_GIT_AUTHOR_NAME: "factory[bot]",
  FACTORY_GIT_AUTHOR_EMAIL: "9+factory[bot]@users.noreply.github.com",
};

const implement = (run: Partial<CliRun> = {}) =>
  startCli({
    argv: ["run", "implement"],
    config: {
      labels: { implement: "bot:build", review: "bot:review" },
      checkCommand: "make test",
    },
    env: IDENTITY,
    eventName: "issues",
    event: {
      action: "labeled",
      label: { name: "bot:build" },
      issue: { number: 21 },
      sender: { login: "alice", id: 101 },
    },
    seed: {
      tickets: [
        {
          number: 21,
          title: "Count widgets",
          body: BODY,
          author: "alice",
          authorAssociation: "MEMBER",
          labels: ["bot:build"],
        },
      ],
      changedPaths: { c1: ["count.ts"] },
    },
    agent: {
      rawOutput: JSON.stringify({
        commits: COMMITS,
        title: "Count widgets",
        summary: "Adds count().",
      }),
      commits: ["c1"],
    },
    ...run,
  });

describe("the CLI running implement", () => {
  it("opens a PR for review after the config's checks pass", async () => {
    const { code, github, built } = await implement();

    expect(code).toBe(0);
    expect(built.checks).toEqual(["make test"]);
    expect(github.openedPullRequests()).toMatchObject([
      { title: "Count widgets", labels: ["bot:review"] },
    ]);
  });

  it("names the branch by the clock outside CI", async () => {
    const { github } = await implement();

    expect(github.branches()).toContain(
      `agent/implement-21-local-${NOW.getTime()}`
    );
  });

  it("names the branch by the CI run and attempt inside CI", async () => {
    const { github } = await implement({
      env: { ...IDENTITY, GITHUB_RUN_ID: "99", GITHUB_RUN_ATTEMPT: "2" },
    });

    expect(github.branches()).toContain("agent/implement-21-99-2");
  });

  it("authors the pushed commits with the factory's git identity", async () => {
    const { github } = await implement();
    const [opened] = github.openedPullRequests();

    expect(github.commitsOn(opened?.headRef ?? "")).toMatchObject([
      {
        sha: "c1",
        author: {
          name: "factory[bot]",
          email: "9+factory[bot]@users.noreply.github.com",
        },
      },
    ]);
  });

  it("refuses commits to a path the config protects", async () => {
    const { code, github } = await implement({
      config: {
        labels: { implement: "bot:build" },
        checkCommand: "make test",
        protectedPaths: ["*.ts"],
      },
    });

    expect(code).toBe(1);
    expect(github.commentsOn(21).join()).toContain("count.ts");
  });

  it("builds no check runner when the config names no check command", async () => {
    const { code, built } = await implement({
      config: { labels: { implement: "bot:build" } },
    });

    expect(code).toBe(1);
    expect(built.checks).toEqual([]);
  });
});
