// Adapter behaviour the fake cannot be seeded with, so it has no place in
// the contract suite (./contract). Everything else is tested there.

import { describe, expect, it } from "vitest";
import { createGitHubAdapter } from "../index.js";
import { replayFetch } from "./contract/replay.js";

const adapterWith = (fetch: typeof globalThis.fetch) =>
  createGitHubAdapter({
    token: "test-token",
    owner: "acme",
    repo: "widgets",
    fetch,
  });

const respondingWith = (body: unknown) =>
  adapterWith(
    async () =>
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
  );

// A PR whose author's account is gone (user: null), from a fork that was
// deleted (head.repo: null).
const orphanedPullRequest = {
  number: 13,
  title: "Paint widgets",
  body: null,
  user: null,
  author_association: "NONE",
  head: { ref: "paint", sha: "0f1e2d3c", repo: null },
  base: { ref: "main", repo: { full_name: "acme/widgets" } },
};

const readOrphanedPullRequest = () => {
  const replay = replayFetch({
    source: "Made up for this test.",
    interactions: [
      {
        request: { method: "GET", path: "/repos/acme/widgets/pulls/13" },
        response: {
          status: 200,
          body: orphanedPullRequest,
          contentType: "application/json",
        },
      },
      {
        request: { method: "POST", path: "/graphql" },
        response: {
          status: 200,
          body: {
            data: {
              repository: {
                pullRequest: { closingIssuesReferences: { nodes: [] } },
              },
            },
          },
          contentType: "application/json",
        },
      },
    ],
  });
  return adapterWith(replay.fetch).gitHost.getPullRequest(13);
};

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

  it("gives a comment by a deleted account no author", async () => {
    const { ticketTracker } = respondingWith([
      { body: "Hi", user: null, author_association: "NONE" },
    ]);

    expect(await ticketTracker.listComments(12)).toEqual([
      { author: "", authorAssociation: "NONE", body: "Hi" },
    ]);
  });

  it("reads a comment without a body as empty", async () => {
    const { ticketTracker } = respondingWith([
      { body: null, user: { login: "zed" }, author_association: "OWNER" },
    ]);

    expect(await ticketTracker.listComments(12)).toEqual([
      { author: "zed", authorAssociation: "OWNER", body: "" },
    ]);
  });

  it("gives a ticket by a deleted account no author", async () => {
    const { ticketTracker } = respondingWith({
      number: 7,
      title: "Count widgets per crate",
      body: null,
      user: null,
      author_association: "NONE",
    });

    expect(await ticketTracker.getTicket(7)).toMatchObject({ author: "" });
  });

  it("gives a PR by a deleted account no author", async () => {
    expect(await readOrphanedPullRequest()).toMatchObject({ author: "" });
  });

  it("treats a PR whose head repository was deleted as a fork", async () => {
    expect(await readOrphanedPullRequest()).toMatchObject({ isFork: true });
  });

  it("names itself software-factory to GitHub", async () => {
    const agents: (string | null)[] = [];
    const { ticketTracker } = adapterWith(async (_input, init) => {
      agents.push(new Headers(init?.headers).get("user-agent"));
      return new Response("[]", {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    await ticketTracker.listComments(12);

    expect(agents).toEqual([expect.stringMatching(/^software-factory /)]);
  });
});
