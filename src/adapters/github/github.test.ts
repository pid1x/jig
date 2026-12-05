// A light check of the GitHub adapter with canned HTTP responses. The full
// contract suite shared with the fake comes later (#13).

import { describe, expect, it } from "vitest";
import { createGitHubAdapter } from "./index.js";

type Route = { status: number; body: unknown };

const fakeFetch = (routes: Record<string, Route>) => {
  const requests: string[] = [];
  const fetch = async (url: string | URL | Request, init?: RequestInit) => {
    const { pathname } = new URL(url.toString());
    const key = `${init?.method ?? "GET"} ${pathname}`;
    requests.push(key);
    const route = routes[key];
    if (!route) return new Response("not found", { status: 404 });
    const text =
      typeof route.body === "string" ? route.body : JSON.stringify(route.body);
    return new Response(text, {
      status: route.status,
      headers: { "content-type": "application/json" },
    });
  };
  return { fetch, requests };
};

const adapter = (routes: Record<string, Route>) => {
  const { fetch, requests } = fakeFetch(routes);
  const github = createGitHubAdapter({
    token: "test-token",
    owner: "acme",
    repo: "widgets",
    fetch,
  });
  return { ...github, requests };
};

describe("GitHub adapter", () => {
  it("reads a PR with the tickets it closes and whether it comes from a fork", async () => {
    const { gitHost } = adapter({
      "GET /repos/acme/widgets/pulls/12": {
        status: 200,
        body: {
          number: 12,
          title: "Count widgets",
          body: null,
          user: { login: "bob" },
          author_association: "CONTRIBUTOR",
          head: {
            ref: "count",
            sha: "def456",
            repo: { full_name: "stranger/widgets" },
          },
          base: { ref: "main", repo: { full_name: "acme/widgets" } },
        },
      },
      "POST /graphql": {
        status: 200,
        body: {
          data: {
            repository: {
              pullRequest: {
                closingIssuesReferences: { nodes: [{ number: 4 }] },
              },
            },
          },
        },
      },
    });

    expect(await gitHost.getPullRequest(12)).toEqual({
      number: 12,
      title: "Count widgets",
      body: "",
      author: "bob",
      authorAssociation: "CONTRIBUTOR",
      headRef: "count",
      headSha: "def456",
      baseRef: "main",
      isFork: true,
      closesTickets: [4],
    });
  });

  it("treats removing a label that is not there as done", async () => {
    const { ticketTracker } = adapter({});

    await expect(
      ticketTracker.removeLabel(12, "agent:review")
    ).resolves.toBeUndefined();
  });

  it("adds labels and comments through the issues endpoints", async () => {
    const { ticketTracker, requests } = adapter({
      "POST /repos/acme/widgets/issues/12/labels": { status: 200, body: [] },
      "POST /repos/acme/widgets/issues/12/comments": { status: 201, body: {} },
    });

    await ticketTracker.addLabel(12, "agent:in-progress");
    await ticketTracker.addComment(12, "**Review verdict: pass**");

    expect(requests).toEqual([
      "POST /repos/acme/widgets/issues/12/labels",
      "POST /repos/acme/widgets/issues/12/comments",
    ]);
  });

  it("reads a ticket with its author's association", async () => {
    const { ticketTracker } = adapter({
      "GET /repos/acme/widgets/issues/4": {
        status: 200,
        body: {
          number: 4,
          title: "Count widgets",
          body: "Count returns the number.",
          user: { login: "carol" },
          author_association: "COLLABORATOR",
        },
      },
    });

    expect(await ticketTracker.getTicket(4)).toEqual({
      number: 4,
      title: "Count widgets",
      body: "Count returns the number.",
      author: "carol",
      authorAssociation: "COLLABORATOR",
    });
  });

  it("reads top-level and review comments with their authors' associations", async () => {
    const { gitHost, ticketTracker } = adapter({
      "GET /repos/acme/widgets/issues/12/comments": {
        status: 200,
        body: [
          {
            body: "Looks close",
            user: { login: "alice" },
            author_association: "OWNER",
          },
          { body: null, user: null, author_association: "NONE" },
        ],
      },
      "GET /repos/acme/widgets/pulls/12/comments": {
        status: 200,
        body: [
          {
            body: "Rename this",
            user: { login: "mallory" },
            author_association: "FIRST_TIME_CONTRIBUTOR",
          },
        ],
      },
    });

    expect(await ticketTracker.listComments(12)).toEqual([
      { author: "alice", authorAssociation: "OWNER", body: "Looks close" },
      { author: "", authorAssociation: "NONE", body: "" },
    ]);
    expect(await gitHost.listReviewComments(12)).toEqual([
      {
        author: "mallory",
        authorAssociation: "FIRST_TIME_CONTRIBUTOR",
        body: "Rename this",
      },
    ]);
  });

  it("treats an author association it does not know as an outsider's", async () => {
    const { ticketTracker } = adapter({
      "GET /repos/acme/widgets/issues/12/comments": {
        status: 200,
        body: [
          {
            body: "Hi",
            user: { login: "zed" },
            author_association: "SOMETHING_NEW",
          },
        ],
      },
    });

    expect(await ticketTracker.listComments(12)).toEqual([
      { author: "zed", authorAssociation: "NONE", body: "Hi" },
    ]);
  });
});
