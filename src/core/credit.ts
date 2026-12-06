// Who a run credits as co-author of the commits it pushes: the human who
// triggered it, never the factory's own bot. When the bot triggered the run
// (review on a PR implement opened), the human is the one who started
// implement, which implement records at the end of the PR body.

import type { PullRequest } from "./ports.js";
import type { TriggerEvent } from "./task.js";

export type Human = TriggerEvent["sender"];

const NOTE = /<!-- software-factory triggered-by: ([A-Za-z0-9-]+) (\d+) -->/g;

/** The note a PR body ends with, naming the human who started the run. */
export const triggeredByNote = ({ login, id }: Human): string =>
  `<!-- software-factory triggered-by: ${login} ${id} -->`;

/**
 * The human to credit, or undefined if the bot triggered the run and the PR
 * names nobody. The last note counts: the agent's text comes before the one
 * the run appends.
 */
export const humanToCredit = (
  { sender }: TriggerEvent,
  {
    botLogin,
    pullRequest,
  }: { botLogin: string | undefined; pullRequest: PullRequest | undefined }
): Human | undefined => {
  if (sender.login !== botLogin) return sender;
  const notes = pullRequest ? [...pullRequest.body.matchAll(NOTE)] : [];
  const note = notes.at(-1);
  if (!note) return undefined;
  return { login: String(note[1]), id: Number(note[2]) };
};
