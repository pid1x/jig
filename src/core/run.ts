// The run lifecycle, the core run entry:
// remove trigger label → add in-progress label → preflight → agent →
// validate output → apply actions → remove in-progress label.

import { applyActions } from "./actions.js";
import { gateCommits } from "./commits.js";
import { OUTPUT_TAG, outputInstructions, parseOutput } from "./output.js";
import type {
  Agent,
  CheckRunner,
  GitHost,
  GitIdentity,
  Logger,
  ModelCredentials,
  TicketTracker,
} from "./ports.js";
import type { RunContext, TaskDefinition, TriggerEvent } from "./task.js";

export type RunSettings = {
  /** Checkout of the subject the agent works in. */
  workdir: string;
  model: string;
  credentials: ModelCredentials;
  labels: { inProgress: string };
  /** Author of commits the run pushes. Needed once an agent commits. */
  commitAuthor?: GitIdentity;
};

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

export type RunOutcome = { status: "skipped" } | { status: "finished" };

export const runTask = async <Output>(
  task: TaskDefinition<Output>,
  { event, ports, settings }: RunInput
): Promise<RunOutcome> => {
  const { ticketTracker, logger } = ports;
  const number = event.subject.number;
  if (!matchesTrigger(task, event)) return { status: "skipped" };

  logger.log({ level: "info", event: "run.started", task: task.name, number });
  await ticketTracker.removeLabel(number, task.trigger.label);
  await ticketTracker.addLabel(number, settings.labels.inProgress);
  try {
    const context = await loadContext(task, event, ports);
    preflight(context);
    const result = await ports.agent.run({
      workdir: settings.workdir,
      prompt: task.prompt(context),
      outputTag: OUTPUT_TAG,
      model: settings.model,
      credentials: settings.credentials,
    });
    const output = parseOutput(task.output, result.rawOutput);
    const { actions, commitAuthor } = await gateCommits(
      task.actions(output, context),
      {
        commits: result.commits,
        checks: ports.checks,
        commitAuthor: settings.commitAuthor,
        workdir: settings.workdir,
      }
    );
    await applyActions(actions, {
      context,
      gitHost: ports.gitHost,
      ticketTracker,
      workdir: settings.workdir,
      commitAuthor,
    });
  } finally {
    await ticketTracker.removeLabel(number, settings.labels.inProgress);
  }
  logger.log({ level: "info", event: "run.finished", task: task.name, number });
  return { status: "finished" };
};

const matchesTrigger = <Output>(
  task: TaskDefinition<Output>,
  event: TriggerEvent
) =>
  event.kind === task.trigger.kind &&
  event.subject.kind === task.trigger.subject &&
  event.label === task.trigger.label;

export class PreflightError extends Error {
  override name = "PreflightError";
}

// Checks that refuse a run before any agent is called.
const preflight = ({ pullRequest }: RunContext) => {
  if (pullRequest.isFork) {
    throw new PreflightError(
      `PR #${pullRequest.number} comes from a fork. Runs refuse fork PRs, ` +
        "because the agent would run a stranger's code with the factory's " +
        "tokens. Push the branch to this repository and add the label again."
    );
  }
};

const loadContext = async <Output>(
  task: TaskDefinition<Output>,
  event: TriggerEvent,
  { gitHost, ticketTracker }: RunPorts
): Promise<RunContext> => {
  const number = event.subject.number;
  const pullRequest = await gitHost.getPullRequest(number);
  const diff = await gitHost.getPullRequestDiff(number);
  const tickets = await Promise.all(
    pullRequest.closesTickets.map((n) => ticketTracker.getTicket(n))
  );
  return {
    pullRequest,
    diff,
    tickets,
    sender: event.sender,
    outputInstructions: outputInstructions(task.output),
  };
};
