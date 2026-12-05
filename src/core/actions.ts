// Applies a task's actions to the subject of a run, in order, stopping at
// the first that fails. Actions are data: the agent never writes to the git
// host or ticket tracker itself.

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
      if (action.comments.length === 0) return;
      return gitHost.addReviewComments(number, action.comments);
    case "mark-ready":
      return gitHost.markReady(number);
    case "open-draft-pull-request":
      return openDraftPullRequest(action, target);
  }
};

type Push = { branch: string; expectedHead: string | undefined };

// Pushes, crediting the human who triggered the run as co-author of every
// commit.
const push = async (
  commits: CommitToPush[],
  { branch, expectedHead }: Push,
  { event, gitHost, workdir, commitAuthor }: ApplyTarget
) => {
  if (!commitAuthor) throw new Error("Pushing commits needs a commit author");
  const { sender } = event;
  const coAuthor = `Co-authored-by: ${sender.login} <${gitHost.noreplyAddress(sender)}>`;
  await gitHost.pushCommits({
    workdir,
    branch,
    expectedHead,
    commits: commits.map(({ sha, message }) => ({
      sha,
      message: `${message}\n\n${coAuthor}`,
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
  const { freshBranch, gitHost, ticketTracker } = target;
  await push(
    action.commits,
    { branch: freshBranch, expectedHead: undefined },
    target
  );
  const number = await gitHost.openDraftPullRequest({
    head: freshBranch,
    title: action.title,
    body: action.body,
  });
  for (const label of action.labels) {
    await ticketTracker.addLabel(number, label);
  }
};
