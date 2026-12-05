// Gates on the commits an agent made, before any action is applied: every
// commit is pushed exactly once by the task's actions (a push or a new PR), the run knows who
// authors them, and the consumer's checks pass on them.

import type { CheckRunner, CommitToPush, GitIdentity } from "./ports.js";
import type { Action } from "./task.js";

export class ChecksFailedError extends Error {
  override name = "ChecksFailedError";
}

export class UnaccountedCommitsError extends Error {
  override name = "UnaccountedCommitsError";
}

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

/** Runs the consumer's checks if there is anything to push. */
export const checkBeforePush = async (
  { checks }: PushPlan,
  workdir: string
) => {
  if (!checks) return;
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

type PushingAction = Extract<
  Action,
  { kind: "push-commits" | "open-draft-pull-request" }
>;

const isPush = (action: Action): action is PushingAction =>
  action.kind === "push-commits" || action.kind === "open-draft-pull-request";

// The commits an action pushes, if it pushes any.
const pushedBy = (action: Action): CommitToPush[][] =>
  isPush(action) ? [action.commits] : [];

const requireCommitsForPullRequests = (actions: Action[]) => {
  if (actions.some((action) => action.kind === "open-draft-pull-request")) {
    throw new UnaccountedCommitsError(
      "The agent made no commits, so there is nothing to open a PR from."
    );
  }
};

const inAgentOrder = (action: Action, commits: string[]): Action => {
  if (!isPush(action)) return action;
  const bySha = new Map(action.commits.map((commit) => [commit.sha, commit]));
  return {
    ...action,
    commits: commits.flatMap((sha): CommitToPush[] => {
      const commit = bySha.get(sha);
      return commit ? [commit] : [];
    }),
  };
};
