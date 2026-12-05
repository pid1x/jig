import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createFakeAgent } from "./fakes/fake-agent.js";
import { createFakeGitHub, type FakePullRequest } from "./fakes/fake-github.js";
import { runTask, type RunInput } from "./run.js";
import { defineTask, type LabelAddedEvent } from "./task.js";

// A made-up task that echoes a greeting back as a comment. It exercises the
// run lifecycle without depending on any preset.
const greetTask = defineTask({
  name: "greet",
  trigger: { kind: "label-added", subject: "pull-request", label: "greet" },
  prompt: (context) =>
    `Greet the author of PR #${context.pullRequest.number}.\n\n${context.outputInstructions}`,
  output: z.object({ greeting: z.string().min(1) }),
  actions: (output) => [{ kind: "comment", body: output.greeting }],
});

const pullRequest = (overrides: Partial<FakePullRequest> = {}) => ({
  number: 7,
  title: "Add a widget",
  body: "Closes #3",
  author: "alice",
  headRef: "widget",
  headSha: "abc123",
  baseRef: "main",
  isFork: false,
  closesTickets: [3],
  labels: ["greet"],
  diff: "diff --git a/widget.ts b/widget.ts\n+export const widget = 1;\n",
  ...overrides,
});

const labelAdded = (label = "greet"): LabelAddedEvent => ({
  kind: "label-added",
  subject: { kind: "pull-request", number: 7 },
  label,
  sender: { login: "alice", id: 1 },
});

const setUp = (
  rawOutput: string | undefined,
  pr: Partial<FakePullRequest> = {}
) => {
  const github = createFakeGitHub({
    pullRequests: [pullRequest(pr)],
    tickets: [{ number: 3, title: "Widgets", body: "Build a widget" }],
  });
  const input = (event: LabelAddedEvent): RunInput => ({
    event,
    ports: {
      gitHost: github.gitHost,
      ticketTracker: github.ticketTracker,
      agent: createFakeAgent({ rawOutput }),
      logger: { log: () => {} },
    },
    settings: {
      workdir: "/tmp/checkout",
      model: "a-model",
      credentials: { name: "MODEL_TOKEN", value: "secret" },
      labels: { inProgress: "agent:in-progress" },
    },
  });
  return { github, input };
};

describe("runTask", () => {
  it("removes the trigger label, comments the validated output and clears agent:in-progress", async () => {
    const { github, input } = setUp(JSON.stringify({ greeting: "Hi alice" }));

    await runTask(greetTask, input(labelAdded()));

    expect(github.labelsOf(7)).toEqual([]);
    expect(github.commentsOn(7)).toEqual(["Hi alice"]);
  });

  it("sets agent:in-progress while the agent works and comments before clearing it", async () => {
    const { github, input } = setUp(JSON.stringify({ greeting: "Hi alice" }));

    await runTask(greetTask, input(labelAdded()));

    expect(github.timelineOf(7)).toEqual([
      { kind: "label-removed", label: "greet" },
      { kind: "label-added", label: "agent:in-progress" },
      { kind: "comment", body: "Hi alice" },
      { kind: "label-removed", label: "agent:in-progress" },
    ]);
  });

  it.each([
    ["no output tag", undefined],
    ["output that is not JSON", "Hi alice"],
    ["output that breaks the schema", JSON.stringify({ greeting: "" })],
  ])(
    "writes no comment for %s and still clears agent:in-progress",
    async (_, raw) => {
      const { github, input } = setUp(raw);

      await expect(runTask(greetTask, input(labelAdded()))).rejects.toThrow(
        /output/
      );

      expect(github.commentsOn(7)).toEqual([]);
      expect(github.labelsOf(7)).toEqual([]);
    }
  );

  it("ignores a label that is not the task's trigger", async () => {
    const { github, input } = setUp(JSON.stringify({ greeting: "Hi" }), {
      labels: ["greet", "bug"],
    });

    const outcome = await runTask(greetTask, input(labelAdded("bug")));

    expect(outcome).toEqual({ status: "skipped" });
    expect(github.timelineOf(7)).toEqual([]);
    expect(github.labelsOf(7)).toEqual(["greet", "bug"]);
  });

  it("refuses a PR from a fork and writes no comment", async () => {
    const { github, input } = setUp(JSON.stringify({ greeting: "Hi" }), {
      isFork: true,
    });

    await expect(runTask(greetTask, input(labelAdded()))).rejects.toThrow(
      /fork/
    );

    expect(github.commentsOn(7)).toEqual([]);
    expect(github.labelsOf(7)).toEqual([]);
  });
});
