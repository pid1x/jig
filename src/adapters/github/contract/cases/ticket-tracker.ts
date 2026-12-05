import type { ContractCase } from "./index.js";

const countWidgets = {
  number: 7,
  title: "Count widgets per crate",
  body: "Show how many widgets each crate holds.",
};

const labelled = {
  tickets: [{ ...countWidgets, labels: ["agent:implement"] }],
};

const VERDICT = "**Review verdict: pass**";

export const ticketTrackerCases: ContractCase[] = [
  {
    operation: "getTicket",
    name: "reads a ticket's title and body",
    seed: { tickets: [countWidgets] },
    recording: "get-ticket",
    act: ({ ticketTracker }) => ticketTracker.getTicket(7),
    outcome: { resolves: countWidgets },
  },
  {
    operation: "getTicket",
    name: "a ticket without a body has an empty body",
    seed: { tickets: [{ number: 8, title: "Polish widgets", body: "" }] },
    recording: "get-ticket-without-body",
    act: ({ ticketTracker }) => ticketTracker.getTicket(8),
    outcome: { resolves: { number: 8, title: "Polish widgets", body: "" } },
  },
  {
    operation: "getTicket",
    name: "a missing ticket fails",
    seed: {},
    recording: "get-ticket-missing",
    act: ({ ticketTracker }) => ticketTracker.getTicket(404),
    outcome: { rejects: true },
  },
  {
    operation: "addLabel",
    name: "adds a label",
    seed: labelled,
    recording: "add-label",
    act: ({ ticketTracker }) => ticketTracker.addLabel(7, "agent:in-progress"),
    outcome: { resolves: undefined },
  },
  {
    operation: "addLabel",
    name: "adding a label that is already there succeeds",
    seed: labelled,
    recording: "add-label-already-there",
    act: ({ ticketTracker }) => ticketTracker.addLabel(7, "agent:implement"),
    outcome: { resolves: undefined },
  },
  {
    operation: "addLabel",
    name: "labelling a missing ticket fails",
    seed: {},
    recording: "add-label-missing",
    act: ({ ticketTracker }) =>
      ticketTracker.addLabel(404, "agent:in-progress"),
    outcome: { rejects: true },
  },
  {
    operation: "removeLabel",
    name: "removes a label",
    seed: labelled,
    recording: "remove-label",
    act: ({ ticketTracker }) => ticketTracker.removeLabel(7, "agent:implement"),
    outcome: { resolves: undefined },
  },
  {
    operation: "removeLabel",
    name: "removing a label that is not there succeeds",
    seed: labelled,
    recording: "remove-label-not-there",
    act: ({ ticketTracker }) => ticketTracker.removeLabel(7, "agent:review"),
    outcome: { resolves: undefined },
  },
  {
    operation: "removeLabel",
    name: "removing a label from a missing ticket fails",
    seed: {},
    recording: "remove-label-missing",
    act: ({ ticketTracker }) => ticketTracker.removeLabel(404, "agent:review"),
    outcome: { rejects: true },
  },
  {
    operation: "addComment",
    name: "adds a comment",
    seed: { tickets: [countWidgets] },
    recording: "add-comment",
    act: ({ ticketTracker }) => ticketTracker.addComment(7, VERDICT),
    outcome: { resolves: undefined },
  },
  {
    operation: "addComment",
    name: "commenting on a missing ticket fails",
    seed: {},
    recording: "add-comment-missing",
    act: ({ ticketTracker }) => ticketTracker.addComment(404, VERDICT),
    outcome: { rejects: true },
  },
];
