// The git host half of the GitHub adapter: pull requests, their diffs and
// review comments, and pushing commits.

import { z } from "zod";
import type {
  DraftPullRequest,
  GitHost,
  PullRequest,
} from "../../core/ports.js";
import { pushCommits, type PushTarget } from "./push.js";
import {
  closingSchema,
  type GitHubClient,
  pullSchema,
  toComment,
} from "./schemas.js";

const CLOSING_QUERY = `query($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      closingIssuesReferences(first: 20) { nodes { number } }
    }
  }
}`;

const toPullRequest = (
  pr: z.infer<typeof pullSchema>,
  closing: z.infer<typeof closingSchema>
): PullRequest => ({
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
      (node) => node.number
    ),
});

const repositorySchema = z.object({ default_branch: z.string() });

const createdSchema = z.object({ number: z.number() });

const openDraftPullRequest = async (
  { octokit, repo }: GitHubClient,
  { head, title, body }: DraftPullRequest
): Promise<number> => {
  const { data: repository } = await octokit.rest.repos.get(repo);
  const { data } = await octokit.rest.pulls.create({
    ...repo,
    head,
    base: repositorySchema.parse(repository).default_branch,
    title,
    body,
    draft: true,
  });
  return createdSchema.parse(data).number;
};

export const createGitHost = (
  client: GitHubClient,
  pushTarget: PushTarget
): GitHost => {
  const { octokit, repo } = client;
  return {
    async getPullRequest(number) {
      const { data } = await octokit.rest.pulls.get({
        ...repo,
        pull_number: number,
      });
      const pr = pullSchema.parse(data);
      const closing = closingSchema.parse(
        await octokit.graphql(CLOSING_QUERY, { ...repo, number })
      );
      return toPullRequest(pr, closing);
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
    pushCommits: (push) => pushCommits(pushTarget, push),
    noreplyAddress: ({ login, id }) =>
      `${id}+${login}@users.noreply.github.com`,
    openDraftPullRequest: (draft) => openDraftPullRequest(client, draft),
  };
};
