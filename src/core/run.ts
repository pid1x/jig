// The run lifecycle, the core run entry:
// remove trigger label → add in-progress label → preflight → agent →
// validate output → gates and checks (if the agent committed) → apply actions →
// remove in-progress label.
// A failure at any step ends the run blocked instead (see blocked.ts).

import { applyActions } from "./actions.js";
import { blockedComment, errorMessage, type RunStep } from "./blocked.js";
import { checkBeforePush, planPush } from "./commits.js";
import { humanToCredit } from "./credit.js";
import { DEFAULT_PROTECTED_PATHS, refuseGateChanges } from "./gates.js";
import { prepareTask, type PreparedTask } from "./context.js";
import { OUTPUT_TAG, parseOutput } from "./output.js";
import type {
  Agent,
  AgentResult,
  CheckRunner,
  GitHost,
  GitIdentity,
  Logger,
  ModelCredentials,
  TicketTracker,
} from "./ports.js";
import type { AnyTask, TriggerEvent } from "./task.js";

export type RunSettings = {
  /** Checkout of the subject the agent works in. */
  workdir: string;
  model: string;
  credentials: ModelCredentials;
  labels: { inProgress: string; blocked: string };
  /** Link to the run log, for the comment a failed run posts. */
  runUrl: string | undefined;
  /** Unique per run, retries included; names the branch of a new PR. */
  runId: string;
  /** Author of commits the run pushes. Needed once an agent commits. */
  commitAuthor?: GitIdentity;
  /** Globs of the paths no run may change; DEFAULT_PROTECTED_PATHS if unset. */
  protectedPaths?: readonly string[];
  /**
   * The git host login of the factory's own bot. Runs trust PRs it opened,
   * and never credit it as co-author.
   */
  botLogin?: string;
};

/** The labels a run sets on its subject, unless the consumer names others. */
export const DEFAULT_RUN_LABELS = {
  inProgress: "agent:in-progress",
  blocked: "agent:blocked",
} satisfies RunSettings["labels"];

export type RunPorts = {
  gitHost: GitHost;
  ticketTracker: TicketTracker;
  agent: Agent;
  /** The consumer's checks. Needed once an agent commits. */
  checks?: CheckRunner;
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
  const { ticketTracker, logger } = ports;
  const number = event.subject.number;
  if (!matchesTrigger(task, event)) return { status: "skipped" };

  logger.log({ level: "info", event: "run.started", task: task.name, number });
  const progress: { step: RunStep } = { step: "preflight" };
  try {
    await ticketTracker.removeLabel(number, task.trigger.label);
    // Re-adding the trigger label is how a maintainer retries a blocked run.
    await ticketTracker.removeLabel(number, settings.labels.blocked);
    await ticketTracker.addLabel(number, settings.labels.inProgress);
    const prepared = await prepareTask(task, event, {
      ...ports,
      botLogin: settings.botLogin,
    });
    progress.step = "agent";
    const result = await ports.agent.run({
      workdir: settings.workdir,
      prompt: prepared.prompt,
      outputTag: OUTPUT_TAG,
      model: settings.model,
      credentials: settings.credentials,
    });
    const finished = { event, prepared, result, ports, settings };
    await applyResult(task, finished, progress);
    await ticketTracker.removeLabel(number, settings.labels.inProgress);
  } catch (error) {
    const { step } = progress;
    return block(
      task,
      { number, step, reason: errorMessage(error) },
      { ports, settings }
    );
  }
  logger.log({ level: "info", event: "run.finished", task: task.name, number });
  return { status: "finished" };
};

type Finished<Output> = {
  event: TriggerEvent;
  prepared: PreparedTask<Output>;
  result: AgentResult;
  ports: RunPorts;
  settings: RunSettings;
};

// Validates the agent's output, refuses commits that touch the gates, checks
// the commits, then applies the actions. Records the step it is in, so a failure names it.
const applyResult = async <Output>(
  task: AnyTask<Output>,
  { event, prepared, result, ports, settings }: Finished<Output>,
  progress: { step: RunStep }
) => {
  progress.step = "validation";
  const output = parseOutput(task.output, result.rawOutput);
  const plan = planPush(prepared.actions(output), {
    commits: result.commits,
    checks: ports.checks,
    commitAuthor: settings.commitAuthor,
  });
  progress.step = "gates";
  await refuseGateChanges(result.commits, {
    gitHost: ports.gitHost,
    workdir: settings.workdir,
    protectedPaths: settings.protectedPaths ?? DEFAULT_PROTECTED_PATHS,
  });
  progress.step = "checks";
  await checkBeforePush(plan, {
    gitHost: ports.gitHost,
    workdir: settings.workdir,
  });
  progress.step = "apply";
  await applyActions(plan.actions, {
    event,
    coAuthor: humanToCredit(event, {
      botLogin: settings.botLogin,
      pullRequest: prepared.pullRequest,
    }),
    pullRequest: prepared.pullRequest,
    freshBranch: `agent/${task.name}-${event.subject.number}-${settings.runId}`,
    gitHost: ports.gitHost,
    ticketTracker: ports.ticketTracker,
    workdir: settings.workdir,
    commitAuthor: plan.commitAuthor,
  });
};

// Ends a failed run: clear in-progress, add blocked, explain in a comment.
// If even that fails, throw both errors so the CI run goes red.
const block = async <Output>(
  task: AnyTask<Output>,
  failure: { number: number; step: RunStep; reason: string },
  { ports, settings }: Pick<RunInput, "ports" | "settings">
): Promise<RunOutcome> => {
  const { ticketTracker, logger } = ports;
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

// Label-added is the only trigger kind, so the kind always matches.
const matchesTrigger = <Output>(task: AnyTask<Output>, event: TriggerEvent) =>
  event.subject.kind === task.trigger.subject &&
  event.label === task.trigger.label;
