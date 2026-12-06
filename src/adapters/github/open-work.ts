// What implement checks before it starts on a ticket: the open PRs that
// already close it.

import { z } from "zod";
import type { GitHubClient } from "./schemas.js";

// includeClosedPrs: false leaves out closed and merged PRs; the state
// filter below keeps that true should GitHub change the default.
const CLOSED_BY_QUERY = `query($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) {
    issue(number: $number) {
      closedByPullRequestsReferences(first: 20, includeClosedPrs: false) {
        nodes { number state }
      }
    }
  }
}`;

const closedBySchema = z.object({
  repository: z.object({
    issue: z.object({
      closedByPullRequestsReferences: z.object({
        nodes: z.array(z.object({ number: z.number(), state: z.string() })),
      }),
    }),
  }),
});

export const listOpenPullRequestsClosing = async (
  { octokit, repo }: GitHubClient,
  ticket: number
): Promise<number[]> => {
  const data = closedBySchema.parse(
    await octokit.graphql(CLOSED_BY_QUERY, { ...repo, number: ticket })
  );
  return data.repository.issue.closedByPullRequestsReferences.nodes
    .filter((node) => node.state === "OPEN")
    .map((node) => node.number);
};
