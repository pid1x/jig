import { pullRequest } from "./git-host.js";
import type { ContractCase } from "./index.js";

const BRANCH = "agent/implement-7-1001-1";

const ticket = {
  number: 7,
  title: "Count widgets per crate",
  body: "## What to build\n\nA count.",
  author: "alice",
  authorAssociation: "OWNER" as const,
};

const draft = {
  head: BRANCH,
  title: "Count widgets per crate",
  body: "Adds countWidgets with a test.\n\nCloses #7",
};

// The recordings are hand-written from GitHub's documented responses: no
// PR was opened on a live repository to record them.
export const draftPullRequestCases: ContractCase[] = [
  {
    operation: "openDraftPullRequest",
    name: "opens a draft PR from a pushed branch against the default branch",
    seed: { tickets: [ticket], branches: { [BRANCH]: ["c1"] } },
    recording: "open-draft-pull-request",
    act: ({ gitHost }) => gitHost.openDraftPullRequest(draft),
    outcome: { resolves: 8 },
  },
  {
    operation: "openDraftPullRequest",
    name: "numbers the PR after the highest PR when there are no tickets",
    seed: {
      pullRequests: [{ ...pullRequest, number: 7 }],
      branches: { [BRANCH]: ["c1"] },
    },
    recording: "open-draft-pull-request",
    act: ({ gitHost }) => gitHost.openDraftPullRequest(draft),
    outcome: { resolves: 8 },
  },
  {
    operation: "openDraftPullRequest",
    name: "a branch that was never pushed fails",
    seed: { tickets: [ticket] },
    recording: "open-draft-pull-request-no-branch",
    act: ({ gitHost }) => gitHost.openDraftPullRequest(draft),
    outcome: { rejects: true },
  },
];
