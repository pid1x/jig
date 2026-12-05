import { describe, expect, it } from "vitest";
import { createFakeAgent } from "../../../core/fakes/fake-agent.js";
import { createFakeGitHub } from "../../../core/fakes/fake-github.js";
import { runTask } from "../../../core/run.js";
import { reviewTask } from "../index.js";

// What the review agent reads: the standards files, the tickets the PR
// closes, and what each field of its answer means.

const ticket = (number: number, title: string, body: string) => ({
  number,
  title,
  body,
  author: "bob",
  authorAssociation: "MEMBER" as const,
});

const promptFor = async (closesTickets: number[]) => {
  const github = createFakeGitHub({
    pullRequests: [
      {
        number: 12,
        title: "Count widgets",
        body: "Counts them.",
        author: "bob",
        authorAssociation: "MEMBER",
        headRef: "count-widgets",
        headSha: "def456",
        baseRef: "main",
        isFork: false,
        closesTickets,
        labels: ["agent:review"],
        diff: "+export const count = 2;\n",
      },
    ],
    tickets: [
      ticket(4, "Count widgets", "Count returns the number."),
      ticket(5, "Skip broken widgets", "Count skips broken ones."),
    ],
  });
  const prompts: string[] = [];
  await runTask(reviewTask(), {
    event: {
      kind: "label-added",
      subject: { kind: "pull-request", number: 12 },
      label: "agent:review",
      sender: { login: "bob", id: 2 },
    },
    ports: {
      gitHost: github.gitHost,
      ticketTracker: github.ticketTracker,
      agent: createFakeAgent({
        respond: ({ prompt }) => {
          prompts.push(prompt);
          return { rawOutput: '{"verdict":"pass","reasons":["Fine."]}' };
        },
      }),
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
      commitAuthor: { name: "factory[bot]", email: "bot@example.com" },
    },
  });
  return prompts[0] ?? "";
};

const SCHEMA_INTRO = "It must match this JSON Schema:\n\n";

describe("review's prompt", () => {
  it("lists the default standards files under the first question", async () => {
    expect(await promptFor([4])).toContain(
      "(skip any that do not exist)?\n" +
        "   - CODING_STANDARDS.md\n   - AGENTS.md\n2. What:"
    );
  });

  it("tells the agent to judge a PR that closes no ticket by its description", async () => {
    expect(await promptFor([])).toContain(
      "## The ticket it closes\n\n" +
        "This PR closes no ticket. Judge it against its own description.\n"
    );
  });

  it("gives every ticket the PR closes its own heading", async () => {
    expect(await promptFor([4, 5])).toContain(
      "### Ticket #4: Count widgets\n\nCount returns the number.\n\n" +
        "### Ticket #5: Skip broken widgets\n\nCount skips broken ones.\n"
    );
  });

  it("tells the agent what each field of its answer means", async () => {
    const prompt = await promptFor([4]);

    expect(JSON.parse(prompt.split(SCHEMA_INTRO)[1] ?? "")).toMatchObject({
      properties: {
        verdict: {
          description:
            "pass if the PR may go to a human for merging, else fail",
        },
        reasons: { description: "Why, one finding or observation per entry" },
        fixes: {
          description: "One entry per commit you made, one commit per finding",
          items: {
            properties: {
              commit: { description: "Full SHA of the fix commit" },
              finding: {
                description: "The finding it fixes, as an imperative sentence",
              },
            },
          },
        },
        decisions: {
          description:
            "Findings that need a human decision; each becomes an inline comment",
          items: {
            properties: {
              path: { description: "File the finding concerns" },
              line: {
                description:
                  "Line in the file as it is after your fixes; must be a changed or context line of the PR's diff",
              },
              finding: {
                description:
                  "What needs a human decision, and the options you see",
              },
            },
          },
        },
      },
    });
  });
});
