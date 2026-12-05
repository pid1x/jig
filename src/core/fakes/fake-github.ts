// An in-memory git host and ticket tracker. Tests seed it, run a task, and
// assert on what a human would see: labels, comments and the order they
// changed in.

import type {
  Comment,
  GitHost,
  GitIdentity,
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
};
export type FakeTicket = Ticket & { labels?: string[]; comments?: Comment[] };

export type TimelineEntry =
  | { kind: "label-added"; label: string }
  | { kind: "label-removed"; label: string }
  | { kind: "comment"; body: string };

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
    exists,
    record,
  };
};

type State = ReturnType<typeof createState>;

const createFakeGitHost = ({ pullRequests, branches }: State): GitHost => {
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
        ...rest
      } = pullRequest(number);
      return rest;
    },
    async getPullRequestDiff(number) {
      return pullRequest(number).diff;
    },
    async listReviewComments(number) {
      return [...(pullRequest(number).reviewComments ?? [])];
    },
    async pushCommits({ branch, expectedHead, commits, author }) {
      const current = branches.get(branch);
      if (!current) throw new Error(`No branch ${branch}`);
      const tip = current.at(-1)?.sha;
      if (tip !== expectedHead) {
        throw new Error(
          `Push to ${branch} rejected: its tip is ${tip}, not ${expectedHead}`
        );
      }
      branches.set(branch, [
        ...current,
        ...commits.map(({ sha, message }) => ({ sha, message, author })),
      ]);
    },
    noreplyAddress: ({ login, id }) =>
      `${id}+${login}@users.noreply.github.com`,
  };
};

const createFakeTicketTracker = (state: State): TicketTracker => {
  const { tickets, labels, comments, exists, record } = state;
  return {
    async getTicket(number) {
      const ticket = tickets.get(number);
      if (!ticket) throw new Error(`No ticket #${number}`);
      const { labels: _labels, comments: _comments, ...rest } = ticket;
      return rest;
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
    gitHost: createFakeGitHost(state),
    ticketTracker: createFakeTicketTracker(state),
    labelsOf: (number: number) => [...(state.labels.get(number) ?? [])],
    commentsOn: (number: number) =>
      timelineOf(number).flatMap((entry) =>
        entry.kind === "comment" ? [entry.body] : []
      ),
    timelineOf,
    commitsOn: (branch: string) => [...(state.branches.get(branch) ?? [])],
  };
};
