// Cases for what implement checks before it starts on a ticket: open PRs
// that already close it, and whether the tickets blocking it are open.

import type { FakeTicket } from "../../../../../core/fakes/fake-github.js";
import { pullRequest } from "./git-host.js";
import type { ContractCase } from "./index.js";

const countWidgets: FakeTicket = {
  number: 7,
  title: "Count widgets per crate",
  body: "Show how many widgets each crate holds.",
  author: "alice",
  authorAssociation: "OWNER",
};

// Closed PR #14 closed ticket #7 too, but was merged.
const merged = { ...pullRequest, number: 14, state: "merged" as const };

export const openWorkGitHostCases: ContractCase[] = [
  {
    operation: "listOpenPullRequestsClosing",
    name: "lists the open PRs that close a ticket, not the merged ones",
    seed: { tickets: [countWidgets], pullRequests: [pullRequest, merged] },
    recording: "list-open-pull-requests-closing",
    act: ({ gitHost }) => gitHost.listOpenPullRequestsClosing(7),
    outcome: { resolves: [12] },
  },
  {
    operation: "listOpenPullRequestsClosing",
    name: "a ticket no open PR closes lists none",
    seed: { tickets: [countWidgets] },
    recording: "list-open-pull-requests-closing-none",
    act: ({ gitHost }) => gitHost.listOpenPullRequestsClosing(7),
    outcome: { resolves: [] },
  },
  {
    operation: "listOpenPullRequestsClosing",
    name: "a missing ticket fails",
    seed: {},
    recording: "list-open-pull-requests-closing-missing",
    act: ({ gitHost }) => gitHost.listOpenPullRequestsClosing(404),
    outcome: { rejects: true },
  },
];

export const openWorkTicketTrackerCases: ContractCase[] = [
  {
    operation: "isOpen",
    name: "an open ticket is open",
    seed: { tickets: [countWidgets] },
    recording: "is-open",
    act: ({ ticketTracker }) => ticketTracker.isOpen(7),
    outcome: { resolves: true },
  },
  {
    operation: "isOpen",
    name: "a closed ticket is not open",
    seed: { tickets: [{ ...countWidgets, closed: true }] },
    recording: "is-open-closed",
    act: ({ ticketTracker }) => ticketTracker.isOpen(7),
    outcome: { resolves: false },
  },
  {
    operation: "isOpen",
    name: "a missing ticket fails",
    seed: {},
    recording: "is-open-missing",
    act: ({ ticketTracker }) => ticketTracker.isOpen(404),
    outcome: { rejects: true },
  },
];
