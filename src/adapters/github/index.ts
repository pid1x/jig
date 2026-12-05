// GitHub as the git host and the ticket tracker. Issues and PRs share one
// number space, so labels and top-level comments on PRs go through the
// issues endpoints. API responses are parsed with zod at this edge.

import { Octokit } from "@octokit/rest";
import { z } from "zod";
import type {
  AuthorAssociation,
  Comment,
  GitHost,
  TicketTracker,
} from "../../core/ports.js";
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

const ASSOCIATIONS = [
  "OWNER",
  "MEMBER",
  "COLLABORATOR",
  "CONTRIBUTOR",
  "FIRST_TIME_CONTRIBUTOR",
  "FIRST_TIMER",
  "MANNEQUIN",
  "NONE",
] as const satisfies readonly AuthorAssociation[];

// A value GitHub adds later counts as an outsider's, never as trusted.
const associationSchema = z.enum(ASSOCIATIONS).catch("NONE");

const userSchema = z.object({ login: z.string() }).nullable();

const commentSchema = z.object({
  body: z.string().nullable(),
  user: userSchema,
  author_association: associationSchema,
});

const toComment = (data: unknown): Comment => {
  const comment = commentSchema.parse(data);
  return {
    author: comment.user?.login ?? "",
    authorAssociation: comment.author_association,
    body: comment.body ?? "",
  };
};

const pullSchema = z.object({
  number: z.number(),
  title: z.string(),
  body: z.string().nullable(),
  user: userSchema,
  author_association: associationSchema,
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
  user: userSchema,
  author_association: associationSchema,
});

const CLOSING_QUERY = `query($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      closingIssuesReferences(first: 20) { nodes { number } }
    }
  }
}`;

// GitHub answers 404 both for a label the issue does not have and for an
// issue that does not exist; only the first counts as already removed.
const labelNotThereSchema = z.object({
  status: z.literal(404),
  response: z.object({
    data: z.object({ message: z.literal("Label does not exist") }),
  }),
});

const isLabelNotThere = (error: unknown) =>
  labelNotThereSchema.safeParse(error).success;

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
        authorAssociation: pr.author_association,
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
    async listReviewComments(number) {
      const data = await octokit.paginate(
        octokit.rest.pulls.listReviewComments,
        {
          ...repo,
          pull_number: number,
          per_page: 100,
        }
      );
      return data.map(toComment);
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
        author: issue.user?.login ?? "",
        authorAssociation: issue.author_association,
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
        if (!isLabelNotThere(error)) throw error;
      }
    },
    async addComment(number, body) {
      await octokit.rest.issues.createComment({
        ...repo,
        issue_number: number,
        body,
      });
    },
    async listComments(number) {
      const data = await octokit.paginate(octokit.rest.issues.listComments, {
        ...repo,
        issue_number: number,
        per_page: 100,
      });
      return data.map(toComment);
    },
  };

  return { gitHost, ticketTracker };
};
