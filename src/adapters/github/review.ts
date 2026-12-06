// What review leaves on a PR besides comments: inline review comments and
// the switch from draft to ready.

import { z } from "zod";
import type { LineComment } from "../../core/ports.js";
import type { GitHubClient } from "./schemas.js";

const READY_MUTATION = `mutation($id: ID!) {
  markPullRequestReadyForReview(input: { pullRequestId: $id }) {
    pullRequest { isDraft }
  }
}`;

const draftSchema = z.object({ node_id: z.string(), draft: z.boolean() });

// One review with event COMMENT, never APPROVE: the factory must not count
// as an approval. Without a commit_id GitHub reviews the latest commit, so
// the lines refer to the PR after any fixes the run pushed.
export const addReviewComments = async (
  { octokit, repo }: GitHubClient,
  number: number,
  comments: LineComment[]
) => {
  if (comments.length === 0) return;
  await octokit.rest.pulls.createReview({
    ...repo,
    pull_number: number,
    event: "COMMENT",
    body: "Findings that need your decision are inline.",
    comments: comments.map(({ path, line, body }) => ({
      path,
      line,
      side: "RIGHT",
      body,
    })),
  });
};

export const markReady = async (
  { octokit, repo }: GitHubClient,
  number: number
) => {
  const { data } = await octokit.rest.pulls.get({
    ...repo,
    pull_number: number,
  });
  const pr = draftSchema.parse(data);
  if (!pr.draft) return;
  await octokit.graphql(READY_MUTATION, { id: pr.node_id });
};
