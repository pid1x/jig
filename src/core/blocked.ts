// A failed run ends blocked: the subject gets the blocked label and one
// comment saying what failed, why, what to do and where the run log is. The
// run never retries itself; a maintainer re-adds the trigger label.

/** The run step a failure happened in. */
export type RunStep =
  "preflight" | "agent" | "validation" | "gates" | "checks" | "apply";

const WHAT_TO_DO: Record<RunStep, string> = {
  preflight:
    "The run refused to start. Fix what the reason above names, for example the ticket, the PR or the labels.",
  agent:
    "The agent stopped with an error. Check the run log; if the cause was passing (a rate limit, a network error), a fresh run is enough.",
  validation:
    "The agent's answer did not match what the task expects, so nothing was applied. Check the agent's reply in the run log; a fresh run often succeeds.",
  gates:
    "The agent changed the pre-commit hook or the checks, which a run may not do, so nothing was pushed or posted. Such a change needs a human; take it out of the ticket.",
  checks:
    "The agent left changes it did not commit, or the repository's checks failed on its commits, so nothing was pushed or posted. Read the reason above: a fresh run often commits everything; if the PR itself is red, fix it first.",
  apply:
    "The validated result could not be written to the git host, and part of it may be missing. Check the run log and the factory's permissions on this repository.",
};

export type BlockedComment = {
  task: string;
  step: RunStep;
  reason: string;
  triggerLabel: string;
  runUrl: string | undefined;
};

export const blockedComment = ({
  task,
  step,
  reason,
  triggerLabel,
  runUrl,
}: BlockedComment): string =>
  [
    `**The ${task} run failed at ${step}.**`,
    "",
    "**Why**",
    "",
    reason,
    "",
    "**What to do**",
    "",
    `${WHAT_TO_DO[step]} Then add the \`${triggerLabel}\` label again to start a fresh run.`,
    "",
    "**Run log**",
    "",
    runUrl ?? "There is no run log to link: this run did not happen in CI.",
  ].join("\n");

export const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
