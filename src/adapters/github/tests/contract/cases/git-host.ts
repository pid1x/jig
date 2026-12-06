import { execFile } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { FakePullRequest } from "../../../../../core/fakes/fake-github.js";
import type { ContractCase } from "./index.js";

// An empty git repository in a throwaway directory.
const freshCheckout = async () => {
  const checkout = await mkdtemp(path.join(tmpdir(), "factory-contract-"));
  await promisify(execFile)("git", ["init", "-q"], { cwd: checkout });
  return checkout;
};

const DIFF = [
  "diff --git a/src/crate.ts b/src/crate.ts",
  "index 3b18e51..a1f0c2d 100644",
  "--- a/src/crate.ts",
  "+++ b/src/crate.ts",
  "@@ -1,3 +1,4 @@",
  " export type Crate = { widgets: string[] };",
  "+export const countWidgets = (crate: Crate) => crate.widgets.length;",
  "",
].join("\n");

export const pullRequest: FakePullRequest = {
  number: 12,
  title: "Count widgets per crate",
  body: "Closes #7",
  author: "alice",
  authorAssociation: "OWNER",
  headRef: "agent/implement-7",
  headSha: "a1f0c2d9e8b7a6f5e4d3c2b1a0f9e8d7c6b5a4f3",
  baseRef: "main",
  isFork: false,
  closesTickets: [7],
  labels: ["agent:review"],
  diff: DIFF,
};

const fromFork: FakePullRequest = {
  number: 13,
  title: "Paint widgets",
  body: "",
  author: "mallory",
  authorAssociation: "FIRST_TIME_CONTRIBUTOR",
  headRef: "paint",
  headSha: "0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c",
  baseRef: "main",
  isFork: true,
  closesTickets: [],
  labels: [],
  diff: "",
};

const reviewComments = [
  {
    author: "bob",
    authorAssociation: "COLLABORATOR" as const,
    body: "Name this countWidgetsIn.",
  },
];

const pullRequestOf = ({ labels: _l, diff: _d, ...pr }: FakePullRequest) => pr;

export const gitHostCases: ContractCase[] = [
  {
    operation: "getPullRequest",
    name: "reads a PR with the tickets it closes",
    seed: { pullRequests: [pullRequest] },
    recording: "get-pull-request",
    act: ({ gitHost }) => gitHost.getPullRequest(12),
    outcome: { resolves: pullRequestOf(pullRequest) },
  },
  {
    operation: "getPullRequest",
    name: "a PR from another repository is a fork, and a null body is empty",
    seed: { pullRequests: [fromFork] },
    recording: "get-pull-request-from-fork",
    act: ({ gitHost }) => gitHost.getPullRequest(13),
    outcome: { resolves: pullRequestOf(fromFork) },
  },
  {
    operation: "getPullRequest",
    name: "a missing PR fails",
    seed: {},
    recording: "get-pull-request-missing",
    act: ({ gitHost }) => gitHost.getPullRequest(404),
    outcome: { rejects: true },
  },
  {
    operation: "getPullRequestDiff",
    name: "reads the unified diff",
    seed: { pullRequests: [pullRequest] },
    recording: "get-pull-request-diff",
    act: ({ gitHost }) => gitHost.getPullRequestDiff(12),
    outcome: { resolves: DIFF },
  },
  {
    operation: "getPullRequestDiff",
    name: "a missing PR fails",
    seed: {},
    recording: "get-pull-request-diff-missing",
    act: ({ gitHost }) => gitHost.getPullRequestDiff(404),
    outcome: { rejects: true },
  },
  {
    operation: "listReviewComments",
    name: "lists review comments oldest first, with their authors",
    seed: { pullRequests: [{ ...pullRequest, reviewComments }] },
    recording: "list-review-comments",
    act: ({ gitHost }) => gitHost.listReviewComments(12),
    outcome: { resolves: reviewComments },
  },
  {
    operation: "listReviewComments",
    name: "a PR without review comments lists none",
    seed: { pullRequests: [pullRequest] },
    recording: "list-review-comments-none",
    act: ({ gitHost }) => gitHost.listReviewComments(12),
    outcome: { resolves: [] },
  },
  {
    operation: "listReviewComments",
    name: "a missing PR fails",
    seed: {},
    recording: "list-review-comments-missing",
    act: ({ gitHost }) => gitHost.listReviewComments(404),
    outcome: { rejects: true },
  },
  // pushCommits speaks git, not HTTP, so only its no-op case fits this
  // suite. push.test.ts covers real pushes against a local git remote.
  {
    operation: "pushCommits",
    name: "pushing no commits changes nothing and needs no request",
    seed: { pullRequests: [pullRequest] },
    recording: "push-commits-none",
    act: ({ gitHost }) =>
      gitHost.pushCommits({
        workdir: "/nonexistent",
        branch: pullRequest.headRef,
        expectedHead: pullRequest.headSha,
        commits: [],
        author: { name: "factory[bot]", email: "9+factory[bot]@example.com" },
      }),
    outcome: { resolves: undefined },
  },
  // changedPaths reads the local checkout with git, like pushCommits.
  // changed-paths.test.ts covers real commits.
  {
    operation: "changedPaths",
    name: "no commits change no paths and need no request",
    seed: {},
    recording: "changed-paths-none",
    act: ({ gitHost }) =>
      gitHost.changedPaths({ workdir: "/nonexistent", commits: [] }),
    outcome: { resolves: [] },
  },
  // uncommittedPaths reads the local checkout with git too.
  // uncommitted-paths.test.ts covers changed and untracked files.
  {
    operation: "uncommittedPaths",
    name: "a fresh checkout holds nothing uncommitted and needs no request",
    seed: {},
    recording: "uncommitted-paths-clean",
    act: async ({ gitHost }) => gitHost.uncommittedPaths(await freshCheckout()),
    outcome: { resolves: [] },
  },
  {
    operation: "addReviewComments",
    name: "posts the comments as one review on the latest commit",
    seed: { pullRequests: [pullRequest] },
    recording: "add-review-comments",
    act: ({ gitHost }) =>
      gitHost.addReviewComments(12, [
        { path: "src/crate.ts", line: 2, body: "Should empty crates count?" },
      ]),
    outcome: { resolves: undefined },
  },
  {
    operation: "addReviewComments",
    name: "posting no comments needs no request",
    seed: { pullRequests: [pullRequest] },
    recording: "add-review-comments-none",
    act: ({ gitHost }) => gitHost.addReviewComments(12, []),
    outcome: { resolves: undefined },
  },
  {
    operation: "addReviewComments",
    name: "posting no comments on a missing PR needs no request either",
    seed: {},
    recording: "add-review-comments-none",
    act: ({ gitHost }) => gitHost.addReviewComments(404, []),
    outcome: { resolves: undefined },
  },
  {
    operation: "addReviewComments",
    name: "a missing PR fails",
    seed: {},
    recording: "add-review-comments-missing",
    act: ({ gitHost }) =>
      gitHost.addReviewComments(404, [
        { path: "src/crate.ts", line: 2, body: "Should empty crates count?" },
      ]),
    outcome: { rejects: true },
  },
  {
    operation: "markReady",
    name: "marks a draft PR ready for review",
    seed: { pullRequests: [{ ...pullRequest, draft: true }] },
    recording: "mark-ready",
    act: ({ gitHost }) => gitHost.markReady(12),
    outcome: { resolves: undefined },
  },
  {
    operation: "markReady",
    name: "a PR that is already ready stays as it is",
    seed: { pullRequests: [pullRequest] },
    recording: "mark-ready-already-ready",
    act: ({ gitHost }) => gitHost.markReady(12),
    outcome: { resolves: undefined },
  },
  {
    operation: "markReady",
    name: "a missing PR fails",
    seed: {},
    recording: "mark-ready-missing",
    act: ({ gitHost }) => gitHost.markReady(404),
    outcome: { rejects: true },
  },
  {
    operation: "noreplyAddress",
    name: "credits a user by their GitHub noreply address",
    seed: {},
    recording: "noreply-address",
    act: async ({ gitHost }) =>
      gitHost.noreplyAddress({ login: "alice", id: 1 }),
    outcome: { resolves: "1+alice@users.noreply.github.com" },
  },
];
