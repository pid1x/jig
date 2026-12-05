// An in-memory git host and ticket tracker. Tests seed it, run a task, and
// assert on what a human would see: labels, comments and the order they
// changed in.

import type { GitHost, PullRequest, Ticket, TicketTracker } from "../ports.js";

export type FakePullRequest = PullRequest & { labels: string[]; diff: string };
export type FakeTicket = Ticket & { labels?: string[] };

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
  const timelines = new Map<number, TimelineEntry[]>();
  for (const pr of pullRequests.values()) labels.set(pr.number, [...pr.labels]);
  for (const t of tickets.values()) labels.set(t.number, [...(t.labels ?? [])]);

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
      const { labels: _labels, diff: _diff, ...rest } = pr;
      return rest;
    },
    async getPullRequestDiff(number) {
      const pr = pullRequests.get(number);
      if (!pr) throw new Error(`No PR #${number}`);
      return pr.diff;
    },
  };

  const ticketTracker: TicketTracker = {
    async getTicket(number) {
      const ticket = tickets.get(number);
      if (!ticket) throw new Error(`No ticket #${number}`);
      return { number: ticket.number, title: ticket.title, body: ticket.body };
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
  };

  return {
    gitHost,
    ticketTracker,
    labelsOf: (number: number) => [...(labels.get(number) ?? [])],
    commentsOn: (number: number) =>
      (timelines.get(number) ?? []).flatMap((e) =>
        e.kind === "comment" ? [e.body] : []
      ),
    timelineOf: (number: number) => [...(timelines.get(number) ?? [])],
  };
};
