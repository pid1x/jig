// Turns a GitHub Actions event payload into a core trigger event. Only the
// fields the run uses are parsed.

import { z } from "zod";
import type { TriggerEvent } from "../core/task.js";

const PULL_REQUEST_EVENTS = ["pull_request", "pull_request_target"];
const TICKET_EVENTS = ["issues"];

const sender = z.object({ login: z.string(), id: z.number() });

const labelledPullRequest = z.object({
  action: z.literal("labeled"),
  label: z.object({ name: z.string() }),
  pull_request: z.object({ number: z.number() }),
  sender,
});

const labelledTicket = z.object({
  action: z.literal("labeled"),
  label: z.object({ name: z.string() }),
  issue: z.object({ number: z.number() }),
  sender,
});

const parse = <T>(schema: z.ZodType<T>, what: string, payload: unknown): T => {
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    throw new Error(
      `The ${what} event is not labelled:\n${z.prettifyError(parsed.error)}`
    );
  }
  return parsed.data;
};

export const parseTriggerEvent = (
  eventName: string,
  payload: unknown
): TriggerEvent => {
  if (TICKET_EVENTS.includes(eventName)) {
    const { label, issue, sender } = parse(labelledTicket, eventName, payload);
    return {
      kind: "label-added",
      subject: { kind: "ticket", number: issue.number },
      label: label.name,
      sender,
    };
  }
  if (PULL_REQUEST_EVENTS.includes(eventName)) {
    const { label, pull_request, sender } = parse(
      labelledPullRequest,
      eventName,
      payload
    );
    return {
      kind: "label-added",
      subject: { kind: "pull-request", number: pull_request.number },
      label: label.name,
      sender,
    };
  }
  const events = [...PULL_REQUEST_EVENTS, ...TICKET_EVENTS].join(" or ");
  throw new Error(
    `Cannot start a run from a "${eventName}" event. ` +
      `Wire the task to ${events} with types: [labeled].`
  );
};
