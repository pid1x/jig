// Applies a task's actions to the subject of a run, in order, stopping at
// the first that fails. Actions are data: the agent never writes to the git
// host or ticket tracker itself.

import { triggeredByNote, type Human } from "./credit.js";
import type {
  CommitToPush,
  GitHost,
  GitIdentity,
  PullRequest,
  TicketTracker,
} from "./ports.js";
import type { Action, TriggerEvent } from "./task.js";

export type ApplyTarget = {
  event: TriggerEvent;
  /** The human credited as co-author of pushed commits; never the bot. */
  coAuthor: Human | undefined;
  /** The PR the run works on; undefined when it works on a ticket. */
  pullRequest: PullRequest | undefined;
  /** A branch name no earlier run used, for a new PR. */
  freshBranch: string;
  gitHost: GitHost;
  ticketTracker: TicketTracker;
  workdir: string;
  /** Set by the commit gate whenever there are commits to push. */
  commitAuthor: GitIdentity | undefined;
};

export const applyActions = async (actions: Action[], target: ApplyTarget) => {
  for (const action of actions) await applyAction(action, target);
};

const applyAction = async (action: Action, target: ApplyTarget) => {
  const { event, gitHost, ticketTracker } = target;
  const number = event.subject.number;
  switch (action.kind) {
    case "comment":
      return ticketTracker.addComment(number, action.body);
    case "push-commits":
      return pushToPullRequest(action.commits, target);
    case "review-comments":
      return gitHost.addReviewComments(number, action.comments);
    case "mark-ready":
      return gitHost.markReady(number);
    case "open-draft-pull-request":
      return openDraftPullRequest(action, target);
  }
};

type Push = { branch: string; expectedHead: string | undefined };

// Pushes, crediting the human behind the run as co-author of every commit.
const push = async (
  commits: CommitToPush[],
  { branch, expectedHead }: Push,
  { coAuthor, gitHost, workdir, commitAuthor }: ApplyTarget
) => {
  // Stryker disable next-line all: planPush already refuses commits without an author, so this only narrows the type
  if (!commitAuthor) throw new Error("Pushing commits needs a commit author");
  const trailer = coAuthor
    ? `\n\nCo-authored-by: ${coAuthor.login} <${gitHost.noreplyAddress(coAuthor)}>`
    : "";
  await gitHost.pushCommits({
    workdir,
    branch,
    expectedHead,
    commits: commits.map(({ sha, message }) => ({
      sha,
      message: `${message}${trailer}`,
    })),
    author: commitAuthor,
  });
};

// Pushes onto the PR head the run started from.
const pushToPullRequest = async (
  commits: CommitToPush[],
  target: ApplyTarget
) => {
  if (commits.length === 0) return;
  const { pullRequest } = target;
  if (!pullRequest) {
    throw new Error("A push-commits action needs a PR to push to");
  }
  const branch = pullRequest.headRef;
  await push(commits, { branch, expectedHead: pullRequest.headSha }, target);
};

const openDraftPullRequest = async (
  action: Extract<Action, { kind: "open-draft-pull-request" }>,
  target: ApplyTarget
) => {
  const { freshBranch, gitHost, ticketTracker, coAuthor } = target;
  await push(
    action.commits,
    { branch: freshBranch, expectedHead: undefined },
    target
  );
  const number = await gitHost.openDraftPullRequest({
    head: freshBranch,
    title: action.title,
    // Review reads the note back when the bot asks it to review this PR.
    body: coAuthor
      ? `${action.body}\n\n${triggeredByNote(coAuthor)}`
      : action.body,
  });
  for (const label of action.labels) {
    await ticketTracker.addLabel(number, label);
  }
};
