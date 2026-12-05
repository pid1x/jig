// The run lifecycle, the core run entry:
// remove trigger label → add in-progress label → preflight → agent →
// validate output → consumer checks (if the task asks) → apply actions →
// remove in-progress label.
// A failure at any step ends the run blocked instead (see blocked.ts).

import { applyActions } from "./apply.js";
import { blockedComment, errorMessage, type RunStep } from "./blocked.js";
import { prepareTask } from "./context.js";
import { InvalidOutputError, OUTPUT_TAG, parseOutput } from "./output.js";
import type {
  Agent,
  Checkout,
  GitHost,
  Logger,
  ModelCredentials,
  TicketTracker,
} from "./ports.js";
import type { Action, AnyTask, TriggerEvent } from "./task.js";

export { PreflightError } from "./context.js";

export type RunSettings = {
  /** Checkout of the subject the agent works in. */
  workdir: string;
  model: string;
  credentials: ModelCredentials;
  labels: { inProgress: string; blocked: string };
  /** Link to the run log, for the comment a failed run posts. */
  runUrl: string | undefined;
  /** Unique per run, retries included; names the branch a run pushes. */
  runId: string;
};

export type RunPorts = {
  gitHost: GitHost;
  ticketTracker: TicketTracker;
  checkout: Checkout;
  agent: Agent;
  logger: Logger;
};

export type RunInput = {
  event: TriggerEvent;
  ports: RunPorts;
  settings: RunSettings;
};

export type RunOutcome =
  | { status: "skipped" }
  | { status: "finished" }
  /** The run failed and left the blocked label and a failure comment. */
  | { status: "blocked"; step: RunStep; reason: string };

export const runTask = async <Output>(
  task: AnyTask<Output>,
  { event, ports, settings }: RunInput
): Promise<RunOutcome> => {
  const { ticketTracker, checkout, logger } = ports;
  const number = event.subject.number;
  if (!matchesTrigger(task, event)) return { status: "skipped" };

  logger.log({ level: "info", event: "run.started", task: task.name, number });
  let step: RunStep = "preflight";
  try {
    await ticketTracker.removeLabel(number, task.trigger.label);
    // Re-adding the trigger label is how a maintainer retries a blocked run.
    await ticketTracker.removeLabel(number, settings.labels.blocked);
    await ticketTracker.addLabel(number, settings.labels.inProgress);
    const prepared = await prepareTask(task, event, ports);
    const base = await checkout.head();
    step = "agent";
    const result = await ports.agent.run({
      workdir: settings.workdir,
      prompt: prepared.prompt,
      outputTag: OUTPUT_TAG,
      model: settings.model,
      credentials: settings.credentials,
    });
    step = "validation";
    const actions = prepared.actions(
      parseOutput(task.output, result.rawOutput)
    );
    requireCommitsFor(actions, result.commits);
    if (task.runChecks) {
      step = "checks";
      await requireGreenChecks(checkout);
    }
    step = "apply";
    const branch = `agent/${task.name}-${number}-${settings.runId}`;
    await applyActions(actions, { event, branch, base }, ports);
    await ticketTracker.removeLabel(number, settings.labels.inProgress);
  } catch (error) {
    return block(
      task,
      { number, step, reason: errorMessage(error) },
      ports,
      settings
    );
  }
  logger.log({ level: "info", event: "run.finished", task: task.name, number });
  return { status: "finished" };
};

const requireCommitsFor = (actions: Action[], commits: string[]) => {
  const pushes = actions.some((a) => a.kind === "open-draft-pull-request");
  if (pushes && commits.length === 0) {
    throw new InvalidOutputError(
      "The agent made no commits, so there is nothing to open a PR from."
    );
  }
};

// Keeps the end of long check output, where the failure usually is.
const CHECK_OUTPUT_LIMIT = 3000;

const requireGreenChecks = async (checkout: Checkout) => {
  const checks = await checkout.runChecks();
  if (checks.passed) return;
  throw new Error(
    "The consumer's checks failed on the agent's changes, so nothing was " +
      "pushed. The end of their output:\n\n```\n" +
      checks.output.slice(-CHECK_OUTPUT_LIMIT) +
      "\n```"
  );
};

// Ends a failed run: clear in-progress, add blocked, explain in a comment.
// If even that fails, throw both errors so the CI run goes red.
const block = async <Output>(
  task: AnyTask<Output>,
  failure: { number: number; step: RunStep; reason: string },
  { ticketTracker, logger }: RunPorts,
  settings: RunSettings
): Promise<RunOutcome> => {
  const { number, step, reason } = failure;
  logger.log({
    level: "error",
    event: "run.blocked",
    task: task.name,
    number,
    step,
    reason,
  });
  try {
    await ticketTracker.removeLabel(number, settings.labels.inProgress);
    await ticketTracker.addLabel(number, settings.labels.blocked);
    await ticketTracker.addComment(
      number,
      blockedComment({
        task: task.name,
        step,
        reason,
        triggerLabel: task.trigger.label,
        runUrl: settings.runUrl,
      })
    );
  } catch (error) {
    throw new Error(
      `The ${task.name} run failed at ${step} (${reason}), and marking ` +
        `#${number} blocked failed too: ${errorMessage(error)}`
    );
  }
  return { status: "blocked", step, reason };
};

const matchesTrigger = <Output>(task: AnyTask<Output>, event: TriggerEvent) =>
  event.kind === task.trigger.kind &&
  event.subject.kind === task.trigger.subject &&
  event.label === task.trigger.label;
