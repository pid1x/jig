import { describe, expect, it } from "vitest";
import { createFakeAgent } from "../../../core/fakes/fake-agent.js";
import { createFakeGitHub } from "../../../core/fakes/fake-github.js";
import type { Agent, GitHost } from "../../../core/ports.js";
import { runTask } from "../../../core/run.js";
import { reviewTask } from "../index.js";

const seed = () =>
  createFakeGitHub({
    pullRequests: [
      {
        number: 12,
        title: "Count widgets",
        body: "",
        author: "bob",
        authorAssociation: "MEMBER",
        headRef: "count-widgets",
        headSha: "def456",
        baseRef: "main",
        isFork: false,
        closesTickets: [],
        labels: ["agent:review"],
        diff: "diff --git a/count.ts b/count.ts\n+export const count = 2;\n",
        draft: true,
      },
    ],
  });

type Setup = {
  agent: Agent;
  /** Wraps the fake git host, e.g. to make one call fail. */
  wrap?: (gitHost: GitHost) => GitHost;
  commits?: string[];
};

const review = async ({ agent, wrap = (host) => host }: Setup) => {
  const github = seed();
  const outcome = await runTask(reviewTask(), {
    event: {
      kind: "label-added",
      subject: { kind: "pull-request", number: 12 },
      label: "agent:review",
      sender: { login: "bob", id: 2 },
    },
    ports: {
      gitHost: wrap(github.gitHost),
      ticketTracker: github.ticketTracker,
      agent,
      checks: { run: async () => ({ passed: true, output: "" }) },
      logger: { log: () => {} },
    },
    settings: {
      workdir: "/tmp/pr",
      model: "a-model",
      credentials: { name: "MODEL_TOKEN", value: "secret" },
      labels: { inProgress: "agent:in-progress", blocked: "agent:blocked" },
      runUrl: undefined,
      runId: "1",
      commitAuthor: { name: "factory[bot]", email: "9+factory[bot]@x" },
    },
  });
  return { github, outcome };
};

const answering = (output: object, commits: string[] = []) =>
  createFakeAgent({ rawOutput: JSON.stringify(output), commits });

const decision = {
  path: "count.ts",
  line: 1,
  finding: "Should count include broken widgets? The ticket does not say.",
};

// What a human sees on the PR, in the order it happened.
const timeline = (github: ReturnType<typeof seed>) =>
  github.timelineOf(12).map((entry) => {
    if (entry.kind === "comment")
      return `comment: ${entry.body.split("\n")[0]}`;
    if (entry.kind === "review-comment") {
      return `review comment on ${entry.path}:${entry.line}: ${entry.body}`;
    }
    if (entry.kind === "marked-ready") return "marked ready";
    return `${entry.kind}: ${entry.label}`;
  });

describe("review comments inline and marks the PR ready", () => {
  it("comments inline on findings that need a decision, then posts the verdict, then marks the draft ready", async () => {
    const { github, outcome } = await review({
      agent: answering({
        verdict: "fail",
        reasons: ["Unclear whether broken widgets count."],
        decisions: [decision],
      }),
    });

    expect(outcome).toEqual({ status: "finished" });
    expect(timeline(github)).toEqual([
      "label-removed: agent:review",
      "label-added: agent:in-progress",
      `review comment on count.ts:1: ${decision.finding}`,
      "comment: **Review verdict: fail**",
      "marked ready",
      "label-removed: agent:in-progress",
    ]);
    expect(github.isDraft(12)).toBe(false);
  });

  it("marks the draft ready after a pass verdict too, with no inline comments", async () => {
    const { github } = await review({
      agent: answering({ verdict: "pass", reasons: ["Fine."] }),
    });

    expect(timeline(github)).toEqual([
      "label-removed: agent:review",
      "label-added: agent:in-progress",
      "comment: **Review verdict: pass**",
      "marked ready",
      "label-removed: agent:in-progress",
    ]);
  });

  it("asks the agent to report findings that need a decision with file and line", async () => {
    const { github } = await review({
      agent: createFakeAgent({
        respond: ({ prompt }) => {
          const asks = ["`decisions`", "file and line"].every((text) =>
            prompt.includes(text)
          );
          return {
            rawOutput: JSON.stringify({
              verdict: asks ? "pass" : "fail",
              reasons: ["Asked?"],
            }),
          };
        },
      }),
    });

    expect(github.commentsOn(12)).toEqual([
      "**Review verdict: pass**\n\n- Asked?",
    ]);
  });

  it("pushes fixes before it comments inline", async () => {
    const order: string[] = [];
    const { github } = await review({
      agent: answering(
        {
          verdict: "fail",
          reasons: ["One question left."],
          fixes: [{ commit: "c1", finding: "Export count as a const" }],
          decisions: [decision],
        },
        ["c1"]
      ),
      wrap: (host) => ({
        ...host,
        pushCommits: async (push) => {
          order.push("push");
          await host.pushCommits(push);
        },
        addReviewComments: async (number, comments) => {
          order.push("review comments");
          await host.addReviewComments(number, comments);
        },
      }),
    });

    expect(order).toEqual(["push", "review comments"]);
    expect(github.isDraft(12)).toBe(false);
  });

  it("leaves the PR draft and blocked when the agent crashes", async () => {
    const { github, outcome } = await review({
      agent: {
        run: async () => {
          throw new Error("model unreachable");
        },
      },
    });

    expect(outcome).toMatchObject({ status: "blocked", step: "agent" });
    expect(github.isDraft(12)).toBe(true);
    expect(github.labelsOf(12)).toEqual(["agent:blocked"]);
  });

  it("leaves the PR draft and posts no verdict when the inline comments fail", async () => {
    const { github, outcome } = await review({
      agent: answering({
        verdict: "fail",
        reasons: ["One question left."],
        decisions: [decision],
      }),
      wrap: (host) => ({
        ...host,
        addReviewComments: async () => {
          throw new Error("line must be part of the diff");
        },
      }),
    });

    expect(outcome).toMatchObject({ status: "blocked", step: "apply" });
    expect(github.isDraft(12)).toBe(true);
    expect(github.commentsOn(12)).toEqual([
      expect.stringContaining("**The review run failed at apply.**"),
    ]);
  });
});
