// Turns a GitHub Actions event payload into a core trigger event. Only the
// fields the run uses are parsed.

import { z } from "zod";
import type { TriggerEvent } from "../core/task.js";

const PULL_REQUEST_EVENTS = ["pull_request", "pull_request_target"];

const labelledPullRequest = z.object({
  action: z.literal("labeled"),
  label: z.object({ name: z.string() }),
  pull_request: z.object({ number: z.number() }),
  sender: z.object({ login: z.string(), id: z.number() }),
});

export const parseTriggerEvent = (
  eventName: string,
  payload: unknown
): TriggerEvent => {
  if (!PULL_REQUEST_EVENTS.includes(eventName)) {
    throw new Error(
      `Cannot start a run from a "${eventName}" event. ` +
        `Wire the task to ${PULL_REQUEST_EVENTS.join(" or ")} with types: [labeled].`
    );
  }
  const parsed = labelledPullRequest.safeParse(payload);
  if (!parsed.success) {
    throw new Error(
      `The ${eventName} event is not a labelled PR:\n${z.prettifyError(parsed.error)}`
    );
  }
  const { label, pull_request, sender } = parsed.data;
  return {
    kind: "label-added",
    subject: { kind: "pull-request", number: pull_request.number },
    label: label.name,
    sender,
  };
};
