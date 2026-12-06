// An in-memory git host and ticket tracker. Tests seed it, run a task, and
// assert on what a human would see: labels, comments and the order they
// changed in, plus the branches pushed and the PRs opened.

import type {
  Comment,
  DraftPullRequest,
  GitHost,
  GitIdentity,
  LineComment,
  PullRequest,
  Ticket,
  TicketTracker,
} from "../ports.js";

export type FakePullRequest = PullRequest & {
  labels: string[];
  diff: string;
  /** Top-level comments already on the PR. */
  comments?: Comment[];
  reviewComments?: Comment[];
  /** Defaults to false. */
  draft?: boolean;
  /** Defaults to "open". */
  state?: "open" | "closed" | "merged";
};
export type FakeTicket = Ticket & {
  labels?: string[];
  comments?: Comment[];
  /** Defaults to false. */
  closed?: boolean;
};

export type TimelineEntry =
  | { kind: "label-added"; label: string }
  | { kind: "label-removed"; label: string }
  | { kind: "comment"; body: string }
  | ({ kind: "review-comment" } & LineComment)
  | { kind: "marked-ready" };

export type FakeCommit = {
  sha: string;
  message: string;
  /** Undefined for seeded commits. */
  author: GitIdentity | undefined;
};

export type FakeGitHubSeed = {
  pullRequests?: FakePullRequest[];
  tickets?: FakeTicket[];
  /**
   * Branch name to commit SHAs, oldest first. A PR's head branch defaults to
   * its head SHA alone.
   */
  branches?: Record<string, string[]>;
  /** Commit SHA to the paths it changes; other commits change nothing. */
  changedPaths?: Record<string, string[]>;
  /** Checkout to the paths no commit holds; other checkouts are clean. */
  uncommittedPaths?: Record<string, string[]>;
};

// What a human sees on one ticket or PR. Labels and comments are copied from
// the seed so a test can keep its seed around unchanged.
type Subject = {
  labels: string[];
  comments: Comment[];
  timeline: TimelineEntry[];
};

const toSubject = ({
  labels = [],
  comments = [],
}: {
  labels?: string[];
  comments?: Comment[];
}): Subject => ({ labels: [...labels], comments: [...comments], timeline: [] });

// What the fake knows.
const createState = (seed: FakeGitHubSeed) => {
  const pullRequests = new Map(
    (seed.pullRequests ?? []).map((pr) => [pr.number, pr])
  );
  const tickets = new Map(
    (seed.tickets ?? []).map((ticket) => [ticket.number, ticket])
  );
  const subjects = new Map<number, Subject>();
  for (const seeded of [...pullRequests.values(), ...tickets.values()]) {
    subjects.set(seeded.number, toSubject(seeded));
  }
  const drafts = new Set(
    [...pullRequests.values()].filter((pr) => pr.draft).map((pr) => pr.number)
  );
  const seeded = (shas: string[]): FakeCommit[] =>
    shas.map((sha) => ({ sha, message: "(seed)", author: undefined }));
  const branches = new Map<string, FakeCommit[]>();
  for (const pr of pullRequests.values()) {
    branches.set(pr.headRef, seeded([pr.headSha]));
  }
  for (const [name, shas] of Object.entries(seed.branches ?? {})) {
    branches.set(name, seeded(shas));
  }
  return {
    pullRequests,
    tickets,
    subjects,
    branches,
    drafts,
    /** Numbers of the PRs opened through the port, in order. */
    opened: [] as number[],
    subject: (number: number): Subject => {
      const found = subjects.get(number);
      if (!found) throw new Error(`No ticket or PR #${number}`);
      return found;
    },
    pullRequest: (number: number): FakePullRequest => {
      const pr = pullRequests.get(number);
      if (!pr) throw new Error(`No PR #${number}`);
      return pr;
    },
  };
};

type State = ReturnType<typeof createState>;

// A push never forces: an existing branch must still be at the expected
// tip, and a new branch (no expected tip) must not exist yet.
const pushTo =
  ({ branches }: State): GitHost["pushCommits"] =>
  async ({ branch, expectedHead, commits, author }) => {
    const current = branches.get(branch) ?? [];
    const tip = current.map((commit) => commit.sha).at(-1);
    if (tip !== expectedHead) {
      throw new Error(
        `Push to ${branch} rejected: its tip is ${tip}, not ${expectedHead}`
      );
    }
    branches.set(branch, [
      ...current,
      ...commits.map(({ sha, message }) => ({ sha, message, author })),
    ]);
  };

// The closing keywords, e.g. "Closes #21" or "fixes #3".
const CLOSING = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+#(\d+)/gi;

const closedBy = (body: string): number[] =>
  [...body.matchAll(CLOSING)].map((match) => Number(match[1]));

const openDraft = (state: State, draft: DraftPullRequest): number => {
  const { pullRequests, tickets, branches, subjects } = state;
  const tip = (branches.get(draft.head) ?? []).at(-1);
  // Stryker disable next-line all: without the guard the fake still rejects, with a TypeError on tip.sha; the contract suite pins only that it rejects, and no run opens a PR before it pushes
  if (!tip) throw new Error(`No branch ${draft.head} to open a PR from`);
  const number = Math.max(0, ...pullRequests.keys(), ...tickets.keys()) + 1;
  const pr: FakePullRequest = {
    number,
    title: draft.title,
    body: draft.body,
    author: "factory[bot]",
    authorAssociation: "NONE",
    headRef: draft.head,
    headSha: tip.sha,
    baseRef: "main",
    isFork: false,
    closesTickets: closedBy(draft.body),
    labels: [],
    diff: "",
  };
  pullRequests.set(number, pr);
  subjects.set(number, toSubject(pr));
  state.drafts.add(number);
  state.opened.push(number);
  return number;
};

const openClosing = (state: State, ticket: number): number[] => {
  // Stryker disable next-line StringLiteral: a run reads the ticket before it lists the PRs closing it, so only the contract suite reaches this, and it pins only that the call fails
  if (!state.tickets.has(ticket)) throw new Error(`No ticket #${ticket}`);
  return [...state.pullRequests.values()]
    .filter((pr) => (pr.state ?? "open") === "open")
    .filter((pr) => pr.closesTickets.includes(ticket))
    .map((pr) => pr.number);
};

// Paths of commits and checkouts come from the seed alone; see
// createFakeGitHub.
const createFakeGitHost = (
  state: State
): Omit<GitHost, "changedPaths" | "uncommittedPaths"> => {
  const { drafts, subject, pullRequest } = state;
  return {
    async getPullRequest(number) {
      const {
        labels: _labels,
        diff: _diff,
        comments: _comments,
        reviewComments: _reviewComments,
        draft: _draft,
        state: _state,
        ...rest
      } = pullRequest(number);
      return rest;
    },
    listOpenPullRequestsClosing: async (ticket) => openClosing(state, ticket),
    async getPullRequestDiff(number) {
      return pullRequest(number).diff;
    },
    async listReviewComments(number) {
      return [...(pullRequest(number).reviewComments ?? [])];
    },
    pushCommits: pushTo(state),
    async addReviewComments(number, comments) {
      if (comments.length === 0) return;
      pullRequest(number);
      for (const comment of comments) {
        subject(number).timeline.push({ kind: "review-comment", ...comment });
      }
    },
    async markReady(number) {
      pullRequest(number);
      if (!drafts.delete(number)) return;
      subject(number).timeline.push({ kind: "marked-ready" });
    },
    noreplyAddress: ({ login, id }) =>
      `${id}+${login}@users.noreply.github.com`,
    openDraftPullRequest: async (draft) => openDraft(state, draft),
  };
};

const createFakeTicketTracker = ({
  tickets,
  subject,
}: State): TicketTracker => ({
  async getTicket(number) {
    const ticket = tickets.get(number);
    if (!ticket) throw new Error(`No ticket #${number}`);
    const {
      labels: _labels,
      comments: _comments,
      closed: _closed,
      ...rest
    } = ticket;
    return rest;
  },
  async isOpen(number) {
    const ticket = tickets.get(number);
    if (!ticket) throw new Error(`No ticket #${number}`);
    return !ticket.closed;
  },
  async addLabel(number, label) {
    const found = subject(number);
    if (found.labels.includes(label)) return;
    found.labels = [...found.labels, label];
    found.timeline.push({ kind: "label-added", label });
  },
  async removeLabel(number, label) {
    const found = subject(number);
    if (!found.labels.includes(label)) return;
    found.labels = found.labels.filter((other) => other !== label);
    found.timeline.push({ kind: "label-removed", label });
  },
  async addComment(number, body) {
    subject(number).timeline.push({ kind: "comment", body });
  },
  async listComments(number) {
    return [...subject(number).comments];
  },
});

export const createFakeGitHub = (seed: FakeGitHubSeed = {}) => {
  const state = createState(seed);
  const timelineOf = (number: number) => [...state.subject(number).timeline];
  return {
    gitHost: {
      ...createFakeGitHost(state),
      changedPaths: async ({ commits }) =>
        Object.entries(seed.changedPaths ?? {})
          .filter(([sha]) => commits.includes(sha))
          .flatMap(([, paths]) => paths),
      uncommittedPaths: async (workdir) => [
        ...(seed.uncommittedPaths?.[workdir] ?? []),
      ],
    } satisfies GitHost,
    ticketTracker: createFakeTicketTracker(state),
    labelsOf: (number: number) => [...state.subject(number).labels],
    commentsOn: (number: number) =>
      timelineOf(number).flatMap((entry) =>
        entry.kind === "comment" ? [entry.body] : []
      ),
    timelineOf,
    isDraft: (number: number) => state.drafts.has(number),
    /** A human closes the PR without merging it. */
    closePullRequest: (number: number) => {
      const pr = state.pullRequest(number);
      // Stryker disable next-line StringLiteral: any state but "open" hides the PR from runs; the literal only names which
      state.pullRequests.set(number, { ...pr, state: "closed" });
    },
    commitsOn: (branch: string) => [...(state.branches.get(branch) ?? [])],
    branches: () => [...state.branches.keys()],
    /** PRs opened during the test, with their current labels. */
    openedPullRequests: () =>
      state.opened.map((number) => ({
        ...state.pullRequest(number),
        labels: [...state.subject(number).labels],
        draft: state.drafts.has(number),
      })),
  };
};
