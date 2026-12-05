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
};

// What the fake knows. Labels and comments are copied from the seed so a
// test can keep its seed around unchanged.
const createState = (seed: FakeGitHubSeed) => {
  const pullRequests = new Map(
    (seed.pullRequests ?? []).map((pr) => [pr.number, pr])
  );
  const tickets = new Map(
    (seed.tickets ?? []).map((ticket) => [ticket.number, ticket])
  );
  const labels = new Map<number, string[]>();
  const comments = new Map<number, Comment[]>();
  const timelines = new Map<number, TimelineEntry[]>();
  const drafts = new Set(
    [...pullRequests.values()].flatMap((pr) => (pr.draft ? [pr.number] : []))
  );
  for (const pr of pullRequests.values()) labels.set(pr.number, [...pr.labels]);
  for (const ticket of tickets.values()) {
    labels.set(ticket.number, [...(ticket.labels ?? [])]);
  }
  for (const subject of [...pullRequests.values(), ...tickets.values()]) {
    comments.set(subject.number, [...(subject.comments ?? [])]);
  }
  const seeded = (shas: string[]): FakeCommit[] =>
    shas.map((sha) => ({ sha, message: "(seed)", author: undefined }));
  const branches = new Map<string, FakeCommit[]>();
  for (const pr of pullRequests.values()) {
    branches.set(pr.headRef, seeded([pr.headSha]));
  }
  for (const [name, shas] of Object.entries(seed.branches ?? {})) {
    branches.set(name, seeded(shas));
  }

  const exists = (number: number) => {
    if (!pullRequests.has(number) && !tickets.has(number)) {
      throw new Error(`No ticket or PR #${number}`);
    }
  };
  const record = (number: number, entry: TimelineEntry) => {
    timelines.set(number, [...(timelines.get(number) ?? []), entry]);
  };
  return {
    pullRequests,
    tickets,
    labels,
    comments,
    timelines,
    branches,
    drafts,
    /** Numbers of the PRs opened through the port, in order. */
    opened: [] as number[],
    exists,
    record,
  };
};

type State = ReturnType<typeof createState>;

// A push never forces: an existing branch must still be at the expected
// tip, and a new branch (no expected tip) must not exist yet.
const pushTo =
  ({ branches }: State): GitHost["pushCommits"] =>
  async ({ branch, expectedHead, commits, author }) => {
    const current = branches.get(branch);
    if (expectedHead === undefined && current) {
      throw new Error(`Push to new branch ${branch} rejected: it exists`);
    }
    const tip = current?.at(-1)?.sha;
    if (expectedHead !== undefined && tip !== expectedHead) {
      throw new Error(
        `Push to ${branch} rejected: its tip is ${tip}, not ${expectedHead}`
      );
    }
    branches.set(branch, [
      ...(current ?? []),
      ...commits.map(({ sha, message }) => ({ sha, message, author })),
    ]);
  };

// The closing keywords, e.g. "Closes #21" or "fixes #3".
const CLOSING = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+#(\d+)/gi;

const closedBy = (body: string): number[] =>
  [...body.matchAll(CLOSING)].map((match) => Number(match[1]));

const openDraft = (state: State, draft: DraftPullRequest): number => {
  const { pullRequests, tickets, branches, labels, comments } = state;
  const commits = branches.get(draft.head);
  if (!commits) throw new Error(`No branch ${draft.head} to open a PR from`);
  const number = Math.max(0, ...pullRequests.keys(), ...tickets.keys()) + 1;
  pullRequests.set(number, {
    number,
    title: draft.title,
    body: draft.body,
    author: "factory[bot]",
    authorAssociation: "NONE",
    headRef: draft.head,
    headSha: commits.at(-1)?.sha ?? "",
    baseRef: "main",
    isFork: false,
    closesTickets: closedBy(draft.body),
    labels: [],
    diff: "",
    draft: true,
  });
  labels.set(number, []);
  comments.set(number, []);
  state.drafts.add(number);
  state.opened.push(number);
  return number;
};

const openClosing = (state: State, ticket: number): number[] => {
  if (!state.tickets.has(ticket)) throw new Error(`No ticket #${ticket}`);
  return [...state.pullRequests.values()]
    .filter((pr) => (pr.state ?? "open") === "open")
    .filter((pr) => pr.closesTickets.includes(ticket))
    .map((pr) => pr.number);
};

// Paths of commits come from the seed alone; see createFakeGitHub.
const createFakeGitHost = (state: State): Omit<GitHost, "changedPaths"> => {
  const { pullRequests, drafts, record } = state;
  const pullRequest = (number: number) => {
    const pr = pullRequests.get(number);
    if (!pr) throw new Error(`No PR #${number}`);
    return pr;
  };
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
        record(number, { kind: "review-comment", ...comment });
      }
    },
    async markReady(number) {
      pullRequest(number);
      if (!drafts.delete(number)) return;
      record(number, { kind: "marked-ready" });
    },
    noreplyAddress: ({ login, id }) =>
      `${id}+${login}@users.noreply.github.com`,
    openDraftPullRequest: async (draft) => openDraft(state, draft),
  };
};

const createFakeTicketTracker = (state: State): TicketTracker => {
  const { tickets, labels, comments, exists, record } = state;
  return {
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
      exists(number);
      const current = labels.get(number) ?? [];
      if (current.includes(label)) return;
      labels.set(number, [...current, label]);
      record(number, { kind: "label-added", label });
    },
    async removeLabel(number, label) {
      exists(number);
      const current = labels.get(number) ?? [];
      if (!current.includes(label)) return;
      labels.set(
        number,
        current.filter((other) => other !== label)
      );
      record(number, { kind: "label-removed", label });
    },
    async addComment(number, body) {
      exists(number);
      record(number, { kind: "comment", body });
    },
    async listComments(number) {
      exists(number);
      return [...(comments.get(number) ?? [])];
    },
  };
};

export const createFakeGitHub = (seed: FakeGitHubSeed = {}) => {
  const state = createState(seed);
  const timelineOf = (number: number) => [
    ...(state.timelines.get(number) ?? []),
  ];
  return {
    gitHost: {
      ...createFakeGitHost(state),
      changedPaths: async ({ commits }) =>
        commits.flatMap((sha) => seed.changedPaths?.[sha] ?? []),
    } satisfies GitHost,
    ticketTracker: createFakeTicketTracker(state),
    labelsOf: (number: number) => [...(state.labels.get(number) ?? [])],
    commentsOn: (number: number) =>
      timelineOf(number).flatMap((entry) =>
        entry.kind === "comment" ? [entry.body] : []
      ),
    timelineOf,
    isDraft: (number: number) => state.drafts.has(number),
    /** A human closes the PR without merging it. */
    closePullRequest: (number: number) => {
      const pr = state.pullRequests.get(number);
      if (pr) state.pullRequests.set(number, { ...pr, state: "closed" });
    },
    commitsOn: (branch: string) => [...(state.branches.get(branch) ?? [])],
    branches: () => [...state.branches.keys()],
    /** PRs opened during the test, with their current labels. */
    openedPullRequests: () =>
      state.opened.flatMap((number) => {
        const pr = state.pullRequests.get(number);
        const labels = [...(state.labels.get(number) ?? [])];
        const draft = state.drafts.has(number);
        return pr ? [{ ...pr, labels, draft }] : [];
      }),
  };
};
