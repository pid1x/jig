// Gates on the commits an agent made, before any action is applied: every
// commit is pushed exactly once by the task's actions, the run knows who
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
  const pushes = actions.flatMap((a) => (a.kind === "push-commits" ? [a] : []));
  const named = pushes.flatMap((p) => p.commits.map((c) => c.sha));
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
  if (commits.length === 0) {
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
    actions: actions.map((a) => inAgentOrder(a, commits)),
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

const inAgentOrder = (action: Action, commits: string[]): Action => {
  if (action.kind !== "push-commits") return action;
  const bySha = new Map(action.commits.map((c) => [c.sha, c]));
  return {
    kind: "push-commits",
    commits: commits.flatMap((sha): CommitToPush[] => {
      const commit = bySha.get(sha);
      return commit ? [commit] : [];
    }),
  };
};
