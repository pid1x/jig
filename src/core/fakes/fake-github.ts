// An in-memory git host and ticket tracker. Tests seed it, run a task, and
// assert on what a human would see: labels, comments and the order they
// changed in.

import type { FakeCommit, FakeRemote } from "./fake-checkout.js";
import type {
  Comment,
  GitHost,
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
  draft?: boolean;
};
export type FakeTicket = Ticket & { labels?: string[]; comments?: Comment[] };

export type TimelineEntry =
  | { kind: "label-added"; label: string }
  | { kind: "label-removed"; label: string }
  | { kind: "comment"; body: string };

export type FakeGitHubSeed = {
  pullRequests?: FakePullRequest[];
  tickets?: FakeTicket[];
};

export const createFakeGitHub = (seed: FakeGitHubSeed = {}) => {
  const pullRequests = new Map(
    (seed.pullRequests ?? []).map((pr) => [pr.number, pr])
  );
  const tickets = new Map((seed.tickets ?? []).map((t) => [t.number, t]));
  const labels = new Map<number, string[]>();
  const comments = new Map<number, Comment[]>();
  const timelines = new Map<number, TimelineEntry[]>();
  for (const pr of pullRequests.values()) labels.set(pr.number, [...pr.labels]);
  for (const t of tickets.values()) labels.set(t.number, [...(t.labels ?? [])]);
  for (const subject of [...pullRequests.values(), ...tickets.values()]) {
    comments.set(subject.number, [...(subject.comments ?? [])]);
  }

  const branches = new Map<string, FakeCommit[]>();
  const opened: number[] = [];

  // Like GitHub: a push to a new branch name creates it. Runs only ever push
  // to fresh names, so pushing onto an existing branch is refused here.
  const remote: FakeRemote = {
    receive(branch, commits) {
      if (branches.has(branch)) {
        throw new Error(`Push rejected: branch ${branch} already exists`);
      }
      branches.set(branch, [...commits]);
    },
  };

  const exists = (number: number) => {
    if (!pullRequests.has(number) && !tickets.has(number)) {
      throw new Error(`No ticket or PR #${number}`);
    }
  };
  const record = (number: number, entry: TimelineEntry) => {
    timelines.set(number, [...(timelines.get(number) ?? []), entry]);
  };

  const gitHost: GitHost = {
    async getPullRequest(number) {
      const pr = pullRequests.get(number);
      if (!pr) throw new Error(`No PR #${number}`);
      const {
        labels: _labels,
        diff: _diff,
        comments: _comments,
        reviewComments: _reviewComments,
        draft: _draft,
        ...rest
      } = pr;
      return rest;
    },
    async getPullRequestDiff(number) {
      const pr = pullRequests.get(number);
      if (!pr) throw new Error(`No PR #${number}`);
      return pr.diff;
    },
    async listReviewComments(number) {
      const pr = pullRequests.get(number);
      if (!pr) throw new Error(`No PR #${number}`);
      return [...(pr.reviewComments ?? [])];
    },
    async openDraftPullRequest({ head, title, body }) {
      if (!branches.has(head)) {
        throw new Error(`Cannot open a PR from ${head}: no such branch`);
      }
      const used = [...pullRequests.keys(), ...tickets.keys()];
      const number = Math.max(0, ...used) + 1;
      pullRequests.set(number, {
        number,
        title,
        body,
        author: "software-factory[bot]",
        authorAssociation: "NONE",
        headRef: head,
        headSha: branches.get(head)?.at(-1)?.sha ?? "",
        baseRef: "main",
        isFork: false,
        closesTickets: closedBy(body),
        labels: [],
        diff: "",
        draft: true,
      });
      labels.set(number, []);
      comments.set(number, []);
      opened.push(number);
      return number;
    },
  };

  const ticketTracker: TicketTracker = {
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
        current.filter((l) => l !== label)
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

  return {
    gitHost,
    ticketTracker,
    remote,
    /** PRs opened during the test, with their current labels. */
    openedPullRequests: () =>
      opened.flatMap((n) => {
        const pr = pullRequests.get(n);
        return pr ? [{ ...pr, labels: [...(labels.get(n) ?? [])] }] : [];
      }),
    branches: () => [...branches.keys()],
    /** Commit messages on a pushed branch, oldest first. */
    commitMessagesOn: (branch: string) =>
      (branches.get(branch) ?? []).map((c) => c.message),
    labelsOf: (number: number) => [...(labels.get(number) ?? [])],
    commentsOn: (number: number) =>
      (timelines.get(number) ?? []).flatMap((e) =>
        e.kind === "comment" ? [e.body] : []
      ),
    timelineOf: (number: number) => [...(timelines.get(number) ?? [])],
  };
};

// GitHub's closing keywords, e.g. "Closes #21" or "fixes #3".
const CLOSING = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+#(\d+)/gi;

const closedBy = (body: string): number[] =>
  [...body.matchAll(CLOSING)].map((m) => Number(m[1]));
