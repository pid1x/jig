// The git host half of the GitHub adapter: pull requests, their diffs and
// review comments, pushing commits and opening draft PRs.

import { z } from "zod";
import type { GitHost, PullRequest } from "../../core/ports.js";
import { changedPaths } from "./changed-paths.js";
import { openDraftPullRequest } from "./draft.js";
import { listOpenPullRequestsClosing } from "./open-work.js";
import { pushCommits, type PushTarget } from "./push.js";
import { addReviewComments, markReady } from "./review.js";
import { uncommittedPaths } from "./uncommitted-paths.js";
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

export const createGitHost = (
  { octokit, repo }: GitHubClient,
  pushTarget: PushTarget
): GitHost => ({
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
  listOpenPullRequestsClosing: (ticket) =>
    listOpenPullRequestsClosing({ octokit, repo }, ticket),
  async getPullRequestDiff(number) {
    const { data } = await octokit.rest.pulls.get({
      ...repo,
      pull_number: number,
      mediaType: { format: "diff" },
    });
    return z.string().parse(data);
  },
  async listReviewComments(number) {
    const data = await octokit.paginate(octokit.rest.pulls.listReviewComments, {
      ...repo,
      pull_number: number,
      per_page: 100,
    });
    return data.map(toComment);
  },
  pushCommits: (push) => pushCommits(pushTarget, push),
  addReviewComments: (number, comments) =>
    addReviewComments({ octokit, repo }, number, comments),
  markReady: (number) => markReady({ octokit, repo }, number),
  openDraftPullRequest: (draft) =>
    openDraftPullRequest({ octokit, repo }, draft),
  noreplyAddress: ({ login, id }) => `${id}+${login}@users.noreply.github.com`,
  changedPaths,
  uncommittedPaths,
});
