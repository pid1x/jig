import type { FakePullRequest } from "../../../../core/fakes/fake-github.js";
import type { ContractCase } from "./index.js";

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

const countWidgets: FakePullRequest = {
  number: 12,
  title: "Count widgets per crate",
  body: "Closes #7",
  author: "alice",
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
  headRef: "paint",
  headSha: "0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c",
  baseRef: "main",
  isFork: true,
  closesTickets: [],
  labels: [],
  diff: "",
};

const pullRequestOf = ({ labels: _l, diff: _d, ...pr }: FakePullRequest) => pr;

export const gitHostCases: ContractCase[] = [
  {
    operation: "getPullRequest",
    name: "reads a PR with the tickets it closes",
    seed: { pullRequests: [countWidgets] },
    recording: "get-pull-request",
    act: ({ gitHost }) => gitHost.getPullRequest(12),
    outcome: { resolves: pullRequestOf(countWidgets) },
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
    seed: { pullRequests: [countWidgets] },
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
];
