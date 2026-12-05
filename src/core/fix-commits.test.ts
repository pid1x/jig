import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createFakeAgent } from "./fakes/fake-agent.js";
import { createFakeGitHub } from "./fakes/fake-github.js";
import type { CheckRunner } from "./ports.js";
import { runTask, type RunInput } from "./run.js";
import { defineTask } from "./task.js";

// A made-up task whose agent fixes findings as commits and reports one
// summary per commit. The run pushes them to the PR branch.
const tidyTask = defineTask({
  name: "tidy",
  trigger: { kind: "label-added", subject: "pull-request", label: "tidy" },
  prompt: (context) => `Tidy PR #${context.pullRequest.number}.`,
  output: z.object({
    fixes: z.array(z.object({ commit: z.string(), summary: z.string() })),
  }),
  actions: ({ fixes }) => [
    {
      kind: "push-commits",
      commits: fixes.map((f) => ({ sha: f.commit, message: f.summary })),
    },
    { kind: "comment", body: `Fixed ${fixes.length}` },
  ],
});

const BOT = {
  name: "factory[bot]",
  email: "9+factory[bot]@users.noreply.github.com",
};

const passing: CheckRunner = {
  run: async () => ({ passed: true, output: "" }),
};

type SetUpOptions = {
  fixes: { commit: string; summary: string }[];
  commits?: string[];
  checks?: CheckRunner;
  branchTip?: string[];
};

const setUp = ({
  fixes,
  commits,
  checks = passing,
  branchTip,
}: SetUpOptions) => {
  const github = createFakeGitHub({
    pullRequests: [
      {
        number: 7,
        title: "Add a widget",
        body: "",
        author: "bob",
        headRef: "widget",
        headSha: "abc123",
        baseRef: "main",
        isFork: false,
        closesTickets: [],
        labels: ["tidy"],
        diff: "",
      },
    ],
    branches: branchTip ? { widget: branchTip } : undefined,
  });
  const input: RunInput = {
    event: {
      kind: "label-added",
      subject: { kind: "pull-request", number: 7 },
      label: "tidy",
      sender: { login: "alice", id: 1 },
    },
    ports: {
      gitHost: github.gitHost,
      ticketTracker: github.ticketTracker,
      agent: createFakeAgent({
        rawOutput: JSON.stringify({ fixes }),
        commits: commits ?? fixes.map((f) => f.commit),
      }),
      checks,
      logger: { log: () => {} },
    },
    settings: {
      workdir: "/tmp/checkout",
      model: "a-model",
      credentials: { name: "MODEL_TOKEN", value: "secret" },
      labels: { inProgress: "agent:in-progress" },
      commitAuthor: BOT,
    },
  };
  return { github, input };
};

const trailer = "Co-authored-by: alice <1+alice@users.noreply.github.com>";

describe("runTask with fix commits", () => {
  it("pushes one commit per fix on top of the PR head, authored by the bot with the human as co-author", async () => {
    const { github, input } = setUp({
      fixes: [
        { commit: "f1", summary: "Rename widget to gadget" },
        { commit: "f2", summary: "Add a test for gadget" },
      ],
    });

    await runTask(tidyTask, input);

    expect(github.commitsOn("widget")).toEqual([
      { sha: "abc123", message: "(seed)", author: undefined },
      {
        sha: "f1",
        message: `Rename widget to gadget\n\n${trailer}`,
        author: BOT,
      },
      {
        sha: "f2",
        message: `Add a test for gadget\n\n${trailer}`,
        author: BOT,
      },
    ]);
    expect(github.commentsOn(7)).toEqual(["Fixed 2"]);
  });

  it("pushes nothing and posts nothing when the checks fail on the fix commits", async () => {
    const ranIn: string[] = [];
    const { github, input } = setUp({
      fixes: [{ commit: "f1", summary: "Rename widget to gadget" }],
      checks: {
        run: async (workdir) => {
          ranIn.push(workdir);
          return { passed: false, output: "1 test failed: gadget.test.ts" };
        },
      },
    });

    await expect(runTask(tidyTask, input)).rejects.toThrow(
      /checks failed[\s\S]*1 test failed: gadget\.test\.ts/
    );

    expect(ranIn).toEqual(["/tmp/checkout"]);
    expect(github.commitsOn("widget").map((c) => c.sha)).toEqual(["abc123"]);
    expect(github.commentsOn(7)).toEqual([]);
    expect(github.labelsOf(7)).toEqual([]);
  });

  it("pushes the fixes in the order the agent committed them", async () => {
    const { github, input } = setUp({
      fixes: [
        { commit: "f2", summary: "Add a test for gadget" },
        { commit: "f1", summary: "Rename widget to gadget" },
      ],
      commits: ["f1", "f2"],
    });

    await runTask(tidyTask, input);

    expect(github.commitsOn("widget").map((c) => c.sha)).toEqual([
      "abc123",
      "f1",
      "f2",
    ]);
  });

  it.each([
    ["a commit the output does not name", ["f1", "f2"]],
    ["a fix naming a commit the agent did not make", []],
  ])("pushes nothing and posts nothing for %s", async (_, commits) => {
    const { github, input } = setUp({
      fixes: [{ commit: "f1", summary: "Rename widget to gadget" }],
      commits,
    });

    await expect(runTask(tidyTask, input)).rejects.toThrow(
      /named exactly once/
    );

    expect(github.commitsOn("widget").map((c) => c.sha)).toEqual(["abc123"]);
    expect(github.commentsOn(7)).toEqual([]);
  });

  it("never force-pushes over commits that landed on the branch during the run", async () => {
    const { github, input } = setUp({
      fixes: [{ commit: "f1", summary: "Rename widget to gadget" }],
      branchTip: ["abc123", "human1"],
    });

    await expect(runTask(tidyTask, input)).rejects.toThrow(/rejected/);

    expect(github.commitsOn("widget").map((c) => c.sha)).toEqual([
      "abc123",
      "human1",
    ]);
    expect(github.commentsOn(7)).toEqual([]);
  });

  it.each([
    [
      "no check runner",
      (i: RunInput): RunInput => ({
        ...i,
        ports: { ...i.ports, checks: undefined },
      }),
      /check runner/,
    ],
    [
      "no commit author",
      (i: RunInput): RunInput => ({
        ...i,
        settings: { ...i.settings, commitAuthor: undefined },
      }),
      /commit author/,
    ],
  ])(
    "refuses to push when the agent committed but the run has %s",
    async (_, withoutIt, message) => {
      const { github, input } = setUp({
        fixes: [{ commit: "f1", summary: "Rename widget to gadget" }],
      });

      await expect(runTask(tidyTask, withoutIt(input))).rejects.toThrow(
        message
      );

      expect(github.commitsOn("widget").map((c) => c.sha)).toEqual(["abc123"]);
      expect(github.commentsOn(7)).toEqual([]);
    }
  );
});
