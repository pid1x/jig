// Applies a task's actions to the subject of a run. Actions are data: the
// agent never writes to the git host or ticket tracker itself.

import type { GitHost, GitIdentity, TicketTracker } from "./ports.js";
import type { Action, RunContext } from "./task.js";

export type ApplyTarget = {
  context: RunContext;
  gitHost: GitHost;
  ticketTracker: TicketTracker;
  workdir: string;
  /** Set by the commit gate whenever there are commits to push. */
  commitAuthor: GitIdentity | undefined;
};

export const applyActions = async (
  actions: Action[],
  { context, gitHost, ticketTracker, workdir, commitAuthor }: ApplyTarget
) => {
  const { pullRequest, sender } = context;
  const coAuthor = `Co-authored-by: ${sender.login} <${gitHost.noreplyAddress(sender)}>`;
  for (const action of actions) {
    if (action.kind === "comment") {
      await ticketTracker.addComment(pullRequest.number, action.body);
      continue;
    }
    if (action.commits.length === 0) continue;
    if (!commitAuthor) throw new Error("Pushing commits needs a commit author");
    await gitHost.pushCommits({
      workdir,
      branch: pullRequest.headRef,
      expectedHead: pullRequest.headSha,
      commits: action.commits.map(({ sha, message }) => ({
        sha,
        message: `${message}\n\n${coAuthor}`,
      })),
      author: commitAuthor,
    });
  }
};
