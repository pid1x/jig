// Adapter behaviour the fake cannot be seeded with, so it has no place in
// the contract suite (./contract). Everything else is tested there.

import { describe, expect, it } from "vitest";
import { createGitHubAdapter } from "../index.js";

const respondingWith = (body: unknown) =>
  createGitHubAdapter({
    token: "test-token",
    owner: "acme",
    repo: "widgets",
    fetch: async () =>
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
  });

describe("GitHub adapter", () => {
  it("treats an author association it does not know as an outsider's", async () => {
    const { ticketTracker } = respondingWith([
      {
        body: "Hi",
        user: { login: "zed" },
        author_association: "SOMETHING_NEW",
      },
    ]);

    expect(await ticketTracker.listComments(12)).toEqual([
      { author: "zed", authorAssociation: "NONE", body: "Hi" },
    ]);
  });
});
