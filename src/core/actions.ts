// Applies a task's actions to the subject of a run. Actions are data: the
// agent never writes to the git host or ticket tracker itself.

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
  for (const action of actions) {
    if (action.kind === "comment") {
      const number = target.event.subject.number;
      await target.ticketTracker.addComment(number, action.body);
    } else if (action.kind === "push-commits") {
      await pushToPullRequest(action.commits, target);
    } else {
      await openDraftPullRequest(action, target);
    }
  }
};

type Push = { branch: string; expectedHead: string | undefined };

// Pushes with the triggering human as co-author of every commit.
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
