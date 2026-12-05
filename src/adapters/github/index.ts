// GitHub as the git host and the ticket tracker. Issues and PRs share one
// number space, so labels and top-level comments on PRs go through the
// issues endpoints. API responses are parsed with zod at this edge.

import { Octokit } from "@octokit/rest";
import { z } from "zod";
import type { GitHost, TicketTracker } from "../../core/ports.js";
import { pushCommits } from "./push.js";

export type GitHubAdapterOptions = {
  /** Installation token of the factory's GitHub App. */
  token: string;
  owner: string;
  repo: string;
  /** Replaces the global fetch; for tests. */
  fetch?: typeof globalThis.fetch;
  /** Where commits are pushed; defaults to the repository on github.com. */
  remoteUrl?: string;
};

const pullSchema = z.object({
  number: z.number(),
  title: z.string(),
  body: z.string().nullable(),
  user: z.object({ login: z.string() }).nullable(),
  head: z.object({
    ref: z.string(),
    sha: z.string(),
    repo: z.object({ full_name: z.string() }).nullable(),
  }),
  base: z.object({
    ref: z.string(),
    repo: z.object({ full_name: z.string() }),
  }),
});

const closingSchema = z.object({
  repository: z.object({
    pullRequest: z.object({
      closingIssuesReferences: z.object({
        nodes: z.array(z.object({ number: z.number() })),
      }),
    }),
  }),
});

const issueSchema = z.object({
  number: z.number(),
  title: z.string(),
  body: z.string().nullable(),
});

const CLOSING_QUERY = `query($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      closingIssuesReferences(first: 20) { nodes { number } }
    }
  }
}`;

const isNotFound = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  "status" in error &&
  error.status === 404;

export const createGitHubAdapter = (
  options: GitHubAdapterOptions
): { gitHost: GitHost; ticketTracker: TicketTracker } => {
  const octokit = new Octokit({
    auth: options.token,
    userAgent: "software-factory",
    request: options.fetch ? { fetch: options.fetch } : {},
  });
  const repo = { owner: options.owner, repo: options.repo };

  const gitHost: GitHost = {
    async getPullRequest(number) {
      const { data } = await octokit.rest.pulls.get({
        ...repo,
        pull_number: number,
      });
      const pr = pullSchema.parse(data);
      const closing = closingSchema.parse(
        await octokit.graphql(CLOSING_QUERY, { ...repo, number })
      );
      return {
        number: pr.number,
        title: pr.title,
        body: pr.body ?? "",
        author: pr.user?.login ?? "",
        headRef: pr.head.ref,
        headSha: pr.head.sha,
        baseRef: pr.base.ref,
        // A deleted fork has no head repo; treat it as a fork.
        isFork: pr.head.repo?.full_name !== pr.base.repo.full_name,
        closesTickets:
          closing.repository.pullRequest.closingIssuesReferences.nodes.map(
            (n) => n.number
          ),
      };
    },
    async getPullRequestDiff(number) {
      const { data } = await octokit.rest.pulls.get({
        ...repo,
        pull_number: number,
        mediaType: { format: "diff" },
      });
      return z.string().parse(data);
    },
    pushCommits: (push) =>
      pushCommits(
        {
          token: options.token,
          remoteUrl:
            options.remoteUrl ??
            `https://github.com/${options.owner}/${options.repo}.git`,
        },
        push
      ),
    noreplyAddress: ({ login, id }) =>
      `${id}+${login}@users.noreply.github.com`,
  };

  const ticketTracker: TicketTracker = {
    async getTicket(number) {
      const { data } = await octokit.rest.issues.get({
        ...repo,
        issue_number: number,
      });
      const issue = issueSchema.parse(data);
      return {
        number: issue.number,
        title: issue.title,
        body: issue.body ?? "",
      };
    },
    async addLabel(number, label) {
      await octokit.rest.issues.addLabels({
        ...repo,
        issue_number: number,
        labels: [label],
      });
    },
    async removeLabel(number, label) {
      try {
        await octokit.rest.issues.removeLabel({
          ...repo,
          issue_number: number,
          name: label,
        });
      } catch (error) {
        if (!isNotFound(error)) throw error;
      }
    },
    async addComment(number, body) {
      await octokit.rest.issues.createComment({
        ...repo,
        issue_number: number,
        body,
      });
    },
  };

  return { gitHost, ticketTracker };
};
