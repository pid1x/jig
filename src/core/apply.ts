// Applies a task's validated actions. Apply is not transactional: a failure
// halfway leaves what was already written, and the run blocks.

import { coAuthorTrailer } from "./co-author.js";
import type { Checkout, GitHost, TicketTracker } from "./ports.js";
import type { Action, TriggerEvent } from "./task.js";

export type ApplyTarget = {
  event: TriggerEvent;
  /** Fresh branch name for this run, should an action push one. */
  branch: string;
  /** Commit the agent started from; the agent's commits follow it. */
  base: string;
};

type Writers = {
  gitHost: GitHost;
  ticketTracker: TicketTracker;
  checkout: Checkout;
};

export const applyActions = async (
  actions: Action[],
  target: ApplyTarget,
  writers: Writers
) => {
  for (const action of actions) {
    if (action.kind === "comment") {
      await writers.ticketTracker.addComment(
        target.event.subject.number,
        action.body
      );
    } else {
      await openDraftPullRequest(action, target, writers);
    }
  }
};

const openDraftPullRequest = async (
  action: Extract<Action, { kind: "open-draft-pull-request" }>,
  { event, branch, base }: ApplyTarget,
  { gitHost, ticketTracker, checkout }: Writers
) => {
  await checkout.push({
    branch,
    base,
    trailers: [coAuthorTrailer(event.sender)],
  });
  const number = await gitHost.openDraftPullRequest({
    head: branch,
    title: action.title,
    body: action.body,
  });
  for (const label of action.labels) {
    await ticketTracker.addLabel(number, label);
  }
};
