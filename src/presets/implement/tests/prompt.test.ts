import { describe, expect, it } from "vitest";
import { runImplement } from "./harness.js";

// What the agent reads: the standards files to follow, the maintainers'
// comments, and what each field of its answer means.

const SCHEMA_INTRO = "It must match this JSON Schema:\n\n";

const schemaIn = (prompt: string | undefined): unknown =>
  JSON.parse((prompt ?? "").split(SCHEMA_INTRO)[1] ?? "");

describe("implement's prompt", () => {
  it("lists the default standards files, one per line", async () => {
    const { prompts } = await runImplement();

    expect(prompts[0]).toContain(
      "checkout (skip any that do not exist):\n" +
        "- CODING_STANDARDS.md\n- AGENTS.md\n\nCommit"
    );
  });

  it("lists the standards files the consumer configured", async () => {
    const { prompts } = await runImplement({
      options: { standards: ["STYLE.md"] },
    });

    expect(prompts[0]).toContain(
      "checkout (skip any that do not exist):\n- STYLE.md\n\nCommit"
    );
  });

  it("says so when the ticket has no comments", async () => {
    const { prompts } = await runImplement();

    expect(prompts[0]).toContain(
      "## Comments on the ticket by its maintainers\n\nNo comments.\n"
    );
  });

  it("lists each maintainer's comment on its own line", async () => {
    const { prompts } = await runImplement({
      ticket: {
        comments: [
          { author: "bob", authorAssociation: "MEMBER", body: "One." },
          { author: "carol", authorAssociation: "OWNER", body: "Two." },
        ],
      },
    });

    expect(prompts[0]).toContain("\n\n- bob: One.\n- carol: Two.\n\n");
  });

  it("tells the agent what each field of its answer means", async () => {
    const { prompts } = await runImplement();

    expect(schemaIn(prompts[0])).toMatchObject({
      properties: {
        commits: {
          description: "Every commit you made, oldest first",
          items: {
            properties: {
              sha: { description: "SHA of a commit you made" },
              message: { description: "Its commit message" },
            },
          },
        },
        title: { description: "Title of the PR, an imperative sentence" },
        summary: {
          description:
            "What the PR changes and how each acceptance criterion is tested",
        },
      },
    });
  });

  it("pushes to a branch named after the task, ticket and run", async () => {
    const { github } = await runImplement();

    expect(github.openedPullRequests()[0]?.headRef).toBe(
      "agent/implement-21-1001-1"
    );
  });
});
