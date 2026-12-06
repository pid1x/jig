import { describe, expect, it } from "vitest";
import type { FakePullRequest } from "../../../core/fakes/fake-github.js";
import { runImplement, WELL_FORMED } from "./harness.js";

// What implement tells the human when it refuses a ticket, and which
// headings count as the ticket format.

const openPullRequest: FakePullRequest = {
  number: 30,
  title: "Count widgets",
  body: "Closes #21",
  author: "bob",
  authorAssociation: "MEMBER",
  headRef: "count-widgets",
  headSha: "b1",
  baseRef: "main",
  isFork: false,
  closesTickets: [21],
  labels: [],
  diff: "",
};

describe("implement's refusals", () => {
  it("names every missing section and how to write the ticket format", async () => {
    const body = WELL_FORMED.replace("## What to build", "## Notes").replace(
      "## Blocked by",
      "## Later"
    );

    const { github } = await runImplement({ ticket: { body } });

    expect(github.commentsOn(21)[0]).toContain(
      'Ticket #21 does not have the ticket format: it lacks "What to build", ' +
        '"Blocked by". Implement only starts on a ticket that says what to ' +
        "build, what blocks it and when it is done. Give the ticket a heading " +
        'with text under it for each of "What to build", "Acceptance criteria", ' +
        '"Blocked by" (write "None" under "Blocked by" if nothing blocks it).'
    );
  });

  it("tells the human to finish or close the PR that already closes the ticket", async () => {
    const { github } = await runImplement({
      world: { pullRequests: [openPullRequest] },
    });

    expect(github.commentsOn(21)[0]).toContain(
      "PR #30 is already open and closes ticket #21. Implement opens at most " +
        "one PR per ticket. Finish or close that PR first."
    );
  });

  it("tells the human implement waits for every blocker to close", async () => {
    const { github } = await runImplement({
      ticket: { body: WELL_FORMED.replace("None", "- #16") },
      world: {
        tickets: [
          {
            number: 16,
            title: "Load widgets",
            body: WELL_FORMED,
            author: "alice",
            authorAssociation: "MEMBER",
          },
        ],
      },
    });

    expect(github.commentsOn(21)[0]).toContain(
      "Ticket #21 is blocked by #16, which is still open. Implement waits " +
        'until every ticket under "Blocked by" is closed, so work lands in order.'
    );
  });
});

describe("the ticket format's headings", () => {
  it("counts a heading only at the start of a line", async () => {
    const body = WELL_FORMED.replace(
      "## Acceptance criteria",
      "See ## Acceptance criteria"
    );

    const { github, prompts } = await runImplement({ ticket: { body } });

    expect(prompts).toEqual([]);
    expect(github.commentsOn(21)[0]).toContain(
      'it lacks "Acceptance criteria"'
    );
  });

  it("accepts more than one space after the hashes", async () => {
    const body = WELL_FORMED.replace("## Blocked by", "##   Blocked by");

    const { outcome } = await runImplement({ ticket: { body } });

    expect(outcome).toEqual({ status: "finished" });
  });

  it("gathers the text under a heading that appears twice", async () => {
    const body = `${WELL_FORMED.replace("None", "- #16")}\n\n## Blocked by\n`;

    const { github } = await runImplement({
      ticket: { body },
      world: {
        tickets: [
          {
            number: 16,
            title: "Load widgets",
            body: WELL_FORMED,
            author: "alice",
            authorAssociation: "MEMBER",
          },
        ],
      },
    });

    expect(github.commentsOn(21)[0]).toContain("blocked by #16");
  });
});
