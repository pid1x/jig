import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createFakeAgent } from "./fakes/fake-agent.js";
import { createFakeGitHub } from "./fakes/fake-github.js";
import type { CheckRunner } from "./ports.js";
import { runTask, type RunInput, type RunOutcome } from "./run.js";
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
  body?: string;
  /** Paths the agent changed in its checkout but did not commit. */
  uncommitted?: string[];
};

const setUp = ({
  fixes,
  commits,
  checks = passing,
  branchTip,
  body = "",
  uncommitted,
}: SetUpOptions) => {
  const github = createFakeGitHub({
    pullRequests: [
      {
        number: 7,
        title: "Add a widget",
        body,
        author: "bob",
        authorAssociation: "MEMBER",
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
    uncommittedPaths: uncommitted ? { "/tmp/checkout": uncommitted } : {},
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
      labels: { inProgress: "agent:in-progress", blocked: "agent:blocked" },
      runUrl: undefined,
      runId: "1",
      commitAuthor: BOT,
    },
  };
  return { github, input };
};

type FakeGitHub = ReturnType<typeof setUp>["github"];

const trailer = "Co-authored-by: alice <1+alice@users.noreply.github.com>";

// What a human sees after a run: its outcome, the branch, the first line of
// each comment and the labels.
const seen = (github: FakeGitHub, outcome: RunOutcome) => ({
  outcome,
  branch: github.commitsOn("widget").map((c) => c.sha),
  comments: github.commentsOn(7).map((c) => c.split("\n")[0]),
  labels: github.labelsOf(7),
});

// A blocked run leaves the branch as it was, posts only the blocked comment
// (no "Fixed" comment) and ends with agent:blocked.
const blockedWithoutPush = (
  step: string,
  reason: RegExp | string,
  branch = ["abc123"]
) => ({
  outcome: {
    status: "blocked",
    step,
    reason: typeof reason === "string" ? reason : expect.stringMatching(reason),
  },
  branch,
  comments: [`**The tidy run failed at ${step}.**`],
  labels: ["agent:blocked"],
});

describe("runTask with fix commits", () => {
  it("pushes one commit per fix on top of the PR head, authored by the bot with the human as co-author", async () => {
    const { github, input } = setUp({
      fixes: [
        { commit: "f1", summary: "Rename widget to gadget" },
        { commit: "f2", summary: "Add a test for gadget" },
      ],
    });

    const outcome = await runTask(tidyTask, input);

    expect(outcome).toEqual({ status: "finished" });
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

  it("blocks without pushing when the checks fail on the fix commits", async () => {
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

    const outcome = await runTask(tidyTask, input);

    expect(ranIn).toEqual(["/tmp/checkout"]);
    expect(github.commentsOn(7)[0]).toContain(
      "**What to do**\n\nThe agent left changes it did not commit, or the " +
        "repository's checks failed on its commits"
    );
    expect(seen(github, outcome)).toEqual(
      blockedWithoutPush(
        "checks",
        /checks failed[\s\S]*1 test failed: gadget\.test\.ts/
      )
    );
  });

  it("blocks without checking or pushing when the agent left changes it did not commit", async () => {
    const ranIn: string[] = [];
    const { github, input } = setUp({
      fixes: [{ commit: "f1", summary: "Rename widget to gadget" }],
      checks: {
        run: async (workdir) => {
          ranIn.push(workdir);
          return { passed: true, output: "" };
        },
      },
      uncommitted: ["src/widget.ts", "notes.txt"],
    });

    const outcome = await runTask(tidyTask, input);

    expect(ranIn).toEqual([]);
    expect(github.commentsOn(7)[0]).toContain(
      "**What to do**\n\nThe agent left changes it did not commit, or the " +
        "repository's checks failed on its commits"
    );
    expect(seen(github, outcome)).toEqual(
      blockedWithoutPush(
        "checks",
        "The agent left changes it did not commit, so checks on its checkout " +
          "would not show whether its commits pass, and none were pushed: " +
          "`notes.txt`, `src/widget.ts`."
      )
    );
  });

  it("runs no checks when the agent made no commits", async () => {
    const { github, input } = setUp({
      fixes: [],
      checks: { run: async () => ({ passed: false, output: "red" }) },
    });

    const outcome = await runTask(tidyTask, input);

    expect(outcome).toEqual({ status: "finished" });
    expect(github.commitsOn("widget").map((c) => c.sha)).toEqual(["abc123"]);
    expect(github.commentsOn(7)).toEqual(["Fixed 0"]);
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
    ["a commit the output does not name", ["f1"], ["f1", "f2"]],
    ["a fix naming a commit the agent did not make", ["f1", "f2"], ["f1"]],
  ])("blocks without pushing for %s", async (_, named, commits) => {
    const { github, input } = setUp({
      fixes: named.map((commit) => ({ commit, summary: `Fix ${commit}` })),
      commits,
    });

    const outcome = await runTask(tidyTask, input);

    expect(seen(github, outcome)).toEqual(
      blockedWithoutPush(
        "validation",
        `The agent made commits [${commits.join(", ")}], but the output ` +
          `names [${named.join(", ")}]. Each commit must be named exactly ` +
          "once, so nothing was pushed."
      )
    );
  });

  it("never force-pushes over commits that landed on the branch during the run", async () => {
    const { github, input } = setUp({
      fixes: [{ commit: "f1", summary: "Rename widget to gadget" }],
      branchTip: ["abc123", "human1"],
    });

    const outcome = await runTask(tidyTask, input);

    expect(seen(github, outcome)).toEqual(
      blockedWithoutPush("apply", /rejected/, ["abc123", "human1"])
    );
  });

  it.each([
    [
      "no check runner",
      (i: RunInput): RunInput => ({
        ...i,
        ports: { ...i.ports, checks: undefined },
      }),
      "The agent made commits, but the run has no check runner to check " +
        "them before pushing. Configure the consumer's check command.",
    ],
    [
      "no commit author",
      (i: RunInput): RunInput => ({
        ...i,
        settings: { ...i.settings, commitAuthor: undefined },
      }),
      "The agent made commits, but the run has no commit author to push " +
        "them as. Configure the factory's git identity.",
    ],
  ])(
    "blocks without pushing when the agent committed but the run has %s",
    async (_, withoutIt, reason) => {
      const { github, input } = setUp({
        fixes: [{ commit: "f1", summary: "Rename widget to gadget" }],
      });

      const outcome = await runTask(tidyTask, withoutIt(input));

      expect(seen(github, outcome)).toEqual(
        blockedWithoutPush("validation", reason)
      );
    }
  );

  it.each([
    [
      "credits the human the last note in the PR body names",
      "Fixes #3\n\n<!-- software-factory triggered-by: mallory 6 -->\n\n" +
        "<!-- software-factory triggered-by: carol 3 -->",
      "Rename widget to gadget\n\nCo-authored-by: carol <3+carol@users.noreply.github.com>",
    ],
    [
      "credits nobody when the PR body names no human",
      "Fixes #3",
      "Rename widget to gadget",
    ],
  ])(
    "when the factory's bot triggered the run, %s",
    async (_, body, message) => {
      const { github, input } = setUp({
        fixes: [{ commit: "f1", summary: "Rename widget to gadget" }],
        body,
      });
      const bot = { login: "factory[bot]", id: 9 };

      await runTask(tidyTask, {
        ...input,
        event: { ...input.event, sender: bot },
        settings: { ...input.settings, botLogin: bot.login },
      });

      expect(github.commitsOn("widget").at(-1)?.message).toBe(message);
    }
  );
});
