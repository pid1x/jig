import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createFakeAgent } from "./fakes/fake-agent.js";
import { createFakeGitHub } from "./fakes/fake-github.js";
import type { Agent, TicketTracker } from "./ports.js";
import { runTask, type RunInput, type RunSettings } from "./run.js";
import { defineTask, type LabelAddedEvent } from "./task.js";

// Every failing run ends with agent:blocked and one comment saying what
// failed, why, what to do and where the run log is. Driven through the core
// run entry with a made-up task.
const greetTask = defineTask({
  name: "greet",
  trigger: { kind: "label-added", subject: "pull-request", label: "greet" },
  prompt: (context) => `Greet.\n\n${context.outputInstructions}`,
  output: z.object({ greeting: z.string().min(1) }),
  actions: (output) => [{ kind: "comment", body: output.greeting }],
});

const valid = JSON.stringify({ greeting: "Hi alice" });

const event: LabelAddedEvent = {
  kind: "label-added",
  subject: { kind: "pull-request", number: 7 },
  label: "greet",
  sender: { login: "alice", id: 1 },
};

const settings: RunSettings = {
  workdir: "/tmp/checkout",
  model: "a-model",
  credentials: { name: "MODEL_TOKEN", value: "secret" },
  labels: { inProgress: "agent:in-progress", blocked: "agent:blocked" },
  runUrl: "https://ci.example/runs/42",
  runId: "1",
};

type Options = {
  isFork?: boolean;
  labels?: string[];
  agent?: Agent;
  wrapTracker?: (tracker: TicketTracker) => TicketTracker;
  runUrl?: string | undefined;
  logs?: unknown[];
};

const setUp = ({ isFork = false, labels = ["greet"], ...o }: Options) => {
  const github = createFakeGitHub({
    pullRequests: [
      {
        number: 7,
        title: "Add a widget",
        body: "Closes #3",
        author: "alice",
        authorAssociation: "OWNER",
        headRef: "widget",
        headSha: "abc123",
        baseRef: "main",
        isFork,
        closesTickets: [3],
        labels,
        diff: "diff --git a/w.ts b/w.ts\n+export const w = 1;\n",
      },
    ],
    tickets: [
      {
        number: 3,
        title: "Widgets",
        body: "Build a widget",
        author: "alice",
        authorAssociation: "MEMBER",
      },
    ],
  });
  const tracker = github.ticketTracker;
  const input: RunInput = {
    event,
    ports: {
      gitHost: github.gitHost,
      ticketTracker: o.wrapTracker ? o.wrapTracker(tracker) : tracker,
      agent: o.agent ?? createFakeAgent({ rawOutput: valid }),
      logger: { log: (entry) => o.logs?.push(entry) },
    },
    settings: "runUrl" in o ? { ...settings, runUrl: o.runUrl } : settings,
  };
  return { github, run: () => runTask(greetTask, input) };
};

const crashingAgent: Agent = {
  run: async () => {
    throw new Error("The model refused the request: rate limited");
  },
};

// The first comment fails, as when the git host rejects the task's action.
const failFirstComment = (tracker: TicketTracker): TicketTracker => {
  let failed = false;
  return {
    ...tracker,
    async addComment(number, body) {
      if (!failed) {
        failed = true;
        throw new Error("The git host rejected the comment: 502");
      }
      await tracker.addComment(number, body);
    },
  };
};

describe("a failed run", () => {
  it.each([
    ["preflight", { isFork: true }, /fork/],
    ["agent", { agent: crashingAgent }, /rate limited/],
    [
      "validation",
      { agent: createFakeAgent({ rawOutput: "Hi alice" }) },
      /not valid JSON/,
    ],
    ["validation", { agent: createFakeAgent({}) }, /no <output> tag/],
    [
      "validation",
      { agent: createFakeAgent({ rawOutput: '{"greeting":""}' }) },
      /does not match the task's schema/,
    ],
    ["apply", { wrapTracker: failFirstComment }, /502/],
  ] satisfies [string, Options, RegExp][])(
    "fails at %s, ends with agent:blocked and explains why",
    async (step, options, why) => {
      const { github, run } = setUp(options);

      const outcome = await run();

      expect(outcome).toMatchObject({ status: "blocked", step });
      expect(github.labelsOf(7)).toEqual(["agent:blocked"]);
      expect(github.commentsOn(7)).toHaveLength(1);
      const [comment = ""] = github.commentsOn(7);
      expect(comment).toMatch(new RegExp(`greet.*failed at ${step}`, "i"));
      expect(comment).toMatch(/\*\*Why\*\*/);
      expect(comment).toMatch(why);
      expect(comment).toMatch(/\*\*What to do\*\*[\s\S]*`greet` label again/);
      expect(comment).toContain("https://ci.example/runs/42");
    }
  );

  it("clears agent:in-progress before it adds agent:blocked", async () => {
    const { github, run } = setUp({ agent: crashingAgent });

    await run();

    expect(
      github.timelineOf(7).filter((entry) => entry.kind !== "comment")
    ).toEqual([
      { kind: "label-removed", label: "greet" },
      { kind: "label-added", label: "agent:in-progress" },
      { kind: "label-removed", label: "agent:in-progress" },
      { kind: "label-added", label: "agent:blocked" },
    ]);
  });

  it("says so when there is no run log to link", async () => {
    const { github, run } = setUp({ agent: crashingAgent, runUrl: undefined });

    await run();

    expect(github.commentsOn(7)[0]).toMatch(/no run log/i);
  });

  it("starts fresh when a maintainer adds the trigger label again", async () => {
    const { github, run } = setUp({ labels: ["agent:blocked", "greet"] });

    const outcome = await run();

    expect(outcome).toEqual({ status: "finished" });
    expect(github.labelsOf(7)).toEqual([]);
    expect(github.commentsOn(7)).toEqual(["Hi alice"]);
  });

  it("posts one comment that says what failed, why, what to do and where the log is", async () => {
    const { github, run } = setUp({ agent: crashingAgent });

    await run();

    expect(github.commentsOn(7)).toEqual([
      [
        "**The greet run failed at agent.**",
        "",
        "**Why**",
        "",
        "The model refused the request: rate limited",
        "",
        "**What to do**",
        "",
        "The agent stopped with an error. Check the run log; if the cause " +
          "was passing (a rate limit, a network error), a fresh run is " +
          "enough. Then add the `greet` label again to start a fresh run.",
        "",
        "**Run log**",
        "",
        "https://ci.example/runs/42",
      ].join("\n"),
    ]);
  });

  it.each([
    [{ isFork: true }, "The run refused to start. Fix what the reason"],
    [
      { agent: createFakeAgent({}) },
      "The agent's answer did not match what the task expects",
    ],
    [
      { wrapTracker: failFirstComment },
      "The validated result could not be written to the git host",
    ],
  ] satisfies [Options, string][])(
    "says what to do for the step it failed at",
    async (options, whatToDo) => {
      const { github, run } = setUp(options);

      await run();

      expect(github.commentsOn(7)[0]).toContain(
        `**What to do**\n\n${whatToDo}`
      );
    }
  );

  it("logs the step and reason it was blocked at", async () => {
    const logs: unknown[] = [];
    const { run } = setUp({ agent: crashingAgent, logs });

    await run();

    expect(logs).toContainEqual({
      level: "error",
      event: "run.blocked",
      task: "greet",
      number: 7,
      step: "agent",
      reason: "The model refused the request: rate limited",
    });
  });
});
