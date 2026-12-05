import { describe, expect, it } from "vitest";
import { createFakeCheckout } from "../../core/fakes/fake-checkout.js";
import { createFakeAgent } from "../../core/fakes/fake-agent.js";
import { createFakeGitHub } from "../../core/fakes/fake-github.js";
import type { AgentRequest } from "../../core/ports.js";
import { runTask } from "../../core/run.js";
import { reviewTask } from "./index.js";

const seed = () =>
  createFakeGitHub({
    pullRequests: [
      {
        number: 12,
        title: "Count widgets",
        body: "Closes #4",
        author: "bob",
        authorAssociation: "MEMBER",
        headRef: "count-widgets",
        headSha: "def456",
        baseRef: "main",
        isFork: false,
        closesTickets: [4],
        labels: ["agent:review"],
        diff: "diff --git a/count.ts b/count.ts\n+export const count = 2;\n",
        comments: [
          {
            author: "carol",
            authorAssociation: "COLLABORATOR",
            body: "Count must ignore broken widgets.",
          },
        ],
        reviewComments: [
          {
            author: "carol",
            authorAssociation: "OWNER",
            body: "Name this constant in the plural.",
          },
        ],
      },
    ],
    tickets: [
      {
        number: 4,
        title: "Count widgets",
        body: "Count returns the number.",
        author: "bob",
        authorAssociation: "MEMBER",
      },
    ],
  });

const review = async (
  respond: (request: AgentRequest) => string,
  task = reviewTask()
) => {
  const github = seed();
  await runTask(task, {
    event: {
      kind: "label-added",
      subject: { kind: "pull-request", number: 12 },
      label: "agent:review",
      sender: { login: "bob", id: 2 },
    },
    ports: {
      gitHost: github.gitHost,
      checkout: createFakeCheckout({ remote: github.remote }),
      ticketTracker: github.ticketTracker,
      agent: createFakeAgent({ respond: (r) => ({ rawOutput: respond(r) }) }),
      logger: { log: () => {} },
    },
    settings: {
      workdir: "/tmp/pr",
      model: "a-model",
      credentials: { name: "MODEL_TOKEN", value: "secret" },
      labels: { inProgress: "agent:in-progress", blocked: "agent:blocked" },
      runUrl: undefined,
      runId: "1",
    },
  });
  return github;
};

const verdict = (value: "pass" | "fail", reasons: string[]) =>
  JSON.stringify({ verdict: value, reasons });

describe("review preset", () => {
  it("posts one verdict comment stating pass with its reasons", async () => {
    const github = await review(() =>
      verdict("pass", ["Matches the ticket.", "Follows the standards."])
    );

    expect(github.commentsOn(12)).toEqual([
      "**Review verdict: pass**\n\n- Matches the ticket.\n- Follows the standards.",
    ]);
    expect(github.labelsOf(12)).toEqual([]);
  });

  it("posts a fail verdict with its reasons", async () => {
    const github = await review(() => verdict("fail", ["No test for count."]));

    expect(github.commentsOn(12)).toEqual([
      "**Review verdict: fail**\n\n- No test for count.",
    ]);
  });

  it("gives the agent the diff, the closed ticket, collaborators' comments and the coding standards to judge by", async () => {
    // The fake agent passes only when the prompt holds what review must read.
    const github = await review(
      ({ prompt }) => {
        const sees = [
          "+export const count = 2;",
          "Count returns the number.",
          "carol: Count must ignore broken widgets.",
          "carol: Name this constant in the plural.",
          "STYLE.md",
          "<output>",
        ].every((text) => prompt.includes(text));
        return sees ? verdict("pass", ["Saw it all."]) : verdict("fail", ["?"]);
      },
      reviewTask({ standards: ["STYLE.md"] })
    );

    expect(github.commentsOn(12)).toEqual([
      "**Review verdict: pass**\n\n- Saw it all.",
    ]);
  });

  it("starts on a configured trigger label", async () => {
    const github = await review(
      () => verdict("pass", ["Fine."]),
      reviewTask({ triggerLabel: "please-review" })
    );

    expect(github.commentsOn(12)).toEqual([]);
    expect(github.labelsOf(12)).toEqual(["agent:review"]);
  });
});
