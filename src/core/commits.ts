// Gates on the commits an agent made, before any action is applied: every
// commit is pushed exactly once by the task's actions (a push or a new PR), the run knows who
// authors them, the agent left nothing uncommitted, and the consumer's checks pass on them.

import type {
  CheckRunner,
  CommitToPush,
  GitHost,
  GitIdentity,
} from "./ports.js";
import { isPushingAction, type Action } from "./task.js";

export class ChecksFailedError extends Error {}

export class UncommittedChangesError extends Error {}

export class UnaccountedCommitsError extends Error {}

export type PushPlan = {
  /** The actions, with the commits to push in the order the agent made them. */
  actions: Action[];
  /** Undefined when there is nothing to push. */
  commitAuthor: GitIdentity | undefined;
  /** The check runner to run before pushing; undefined when nothing to push. */
  checks: CheckRunner | undefined;
};

/**
 * Checks that the actions push exactly the commits the agent made, and that
 * the run can check and author them. Throws, before anything changes, if not.
 */
export const planPush = (
  actions: Action[],
  {
    commits,
    checks,
    commitAuthor,
  }: {
    /** Commit SHAs the agent made, oldest first. */
    commits: string[];
    checks: CheckRunner | undefined;
    commitAuthor: GitIdentity | undefined;
  }
): PushPlan => {
  requireOnePushOfEveryCommit(actions, commits);
  if (commits.length === 0) {
    requireCommitsForPullRequests(actions);
    return { actions, commitAuthor: undefined, checks: undefined };
  }
  if (!checks) {
    throw new Error(
      "The agent made commits, but the run has no check runner to check " +
        "them before pushing. Configure the consumer's check command."
    );
  }
  if (!commitAuthor) {
    throw new Error(
      "The agent made commits, but the run has no commit author to push " +
        "them as. Configure the factory's git identity."
    );
  }
  return {
    actions: actions.map((action) => inAgentOrder(action, commits)),
    commitAuthor,
    checks,
  };
};

/**
 * Runs the consumer's checks if there is anything to push. The checks run in
 * the agent's checkout, so it must hold nothing but the commits that get
 * pushed: a checkout with uncommitted changes is refused.
 */
export const checkBeforePush = async (
  { checks }: PushPlan,
  { gitHost, workdir }: { gitHost: GitHost; workdir: string }
) => {
  if (!checks) return;
  const uncommitted = await gitHost.uncommittedPaths(workdir);
  if (uncommitted.length > 0) {
    throw new UncommittedChangesError(
      "The agent left changes it did not commit, so checks on its checkout " +
        "would not show whether its commits pass, and none were pushed: " +
        `${[...uncommitted]
          .sort()
          .map((path) => `\`${path}\``)
          .join(", ")}.`
    );
  }
  const result = await checks.run(workdir);
  if (!result.passed) {
    throw new ChecksFailedError(
      "The consumer's checks failed on the agent's commits, so none were " +
        `pushed:\n${result.output}`
    );
  }
};

const requireOnePushOfEveryCommit = (actions: Action[], commits: string[]) => {
  const pushes = actions.flatMap(pushedBy);
  const named = pushes.flatMap((pushed) => pushed.map((commit) => commit.sha));
  if (pushes.length > 1) {
    throw new UnaccountedCommitsError(
      `The task asked for ${pushes.length} pushes; a run pushes at most once.`
    );
  }
  const sameCommits =
    named.length === commits.length &&
    commits.every((sha) => named.includes(sha));
  if (!sameCommits) {
    throw new UnaccountedCommitsError(
      `The agent made commits [${commits.join(", ")}], but the output names ` +
        `[${named.join(", ")}]. Each commit must be named exactly once, so ` +
        "nothing was pushed."
    );
  }
};

// The commits an action pushes, if it pushes any.
const pushedBy = (action: Action): CommitToPush[][] =>
  isPushingAction(action) ? [action.commits] : [];

const requireCommitsForPullRequests = (actions: Action[]) => {
  if (actions.some((action) => action.kind === "open-draft-pull-request")) {
    throw new UnaccountedCommitsError(
      "The agent made no commits, so there is nothing to open a PR from."
    );
  }
};

const inAgentOrder = (action: Action, commits: string[]): Action => {
  if (!isPushingAction(action)) return action;
  return {
    ...action,
    commits: commits.flatMap((sha) =>
      action.commits.filter((commit) => commit.sha === sha)
    ),
  };
};
