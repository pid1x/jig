// Applies a task's actions to the subject of a run, in order, stopping at
// the first that fails. Actions are data: the agent never writes to the git
// host or ticket tracker itself.

import type {
  CommitToPush,
  GitHost,
  GitIdentity,
  TicketTracker,
} from "./ports.js";
import type { Action, RunContext } from "./task.js";

export type ApplyTarget = {
  context: RunContext;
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
  const { context, gitHost, ticketTracker } = target;
  const number = context.pullRequest.number;
  switch (action.kind) {
    case "comment":
      return ticketTracker.addComment(number, action.body);
    case "push-commits":
      return pushCommits(action.commits, target);
    case "review-comments":
      if (action.comments.length === 0) return;
      return gitHost.addReviewComments(number, action.comments);
    case "mark-ready":
      return gitHost.markReady(number);
  }
};

// Pushes onto the PR head the run started from, crediting the human who
// triggered the run as co-author of every commit.
const pushCommits = async (
  commits: CommitToPush[],
  { context, gitHost, workdir, commitAuthor }: ApplyTarget
) => {
  if (commits.length === 0) return;
  if (!commitAuthor) throw new Error("Pushing commits needs a commit author");
  const { pullRequest, sender } = context;
  const coAuthor = `Co-authored-by: ${sender.login} <${gitHost.noreplyAddress(sender)}>`;
  await gitHost.pushCommits({
    workdir,
    branch: pullRequest.headRef,
    expectedHead: pullRequest.headSha,
    commits: commits.map(({ sha, message }) => ({
      sha,
      message: `${message}\n\n${coAuthor}`,
    })),
    author: commitAuthor,
  });
};
