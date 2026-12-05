// The run lifecycle, the core run entry:
// remove trigger label → add in-progress label → preflight → agent →
// validate output → apply actions → remove in-progress label.
// A failure at any step ends the run blocked instead (see blocked.ts).

import { applyActions } from "./actions.js";
import { blockedComment, errorMessage, type RunStep } from "./blocked.js";
import { checkBeforePush, planPush } from "./commits.js";
import { OUTPUT_TAG, outputInstructions, parseOutput } from "./output.js";
import type {
  Agent,
  AgentResult,
  AuthorAssociation,
  CheckRunner,
  Comment,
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
  labels: { inProgress: string; blocked: string };
  /** Link to the run log, for the comment a failed run posts. */
  runUrl: string | undefined;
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

export type RunOutcome =
  | { status: "skipped" }
  | { status: "finished" }
  /** The run failed and left the blocked label and a failure comment. */
  | { status: "blocked"; step: RunStep; reason: string };

export const runTask = async <Output>(
  task: TaskDefinition<Output>,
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
    const context = await loadContext(task, event, ports);
    preflight(context);
    progress.step = "agent";
    const result = await ports.agent.run({
      workdir: settings.workdir,
      prompt: task.prompt(context),
      outputTag: OUTPUT_TAG,
      model: settings.model,
      credentials: settings.credentials,
    });
    await applyResult(task, { context, result, ports, settings }, progress);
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

type Finished = {
  context: RunContext;
  result: AgentResult;
  ports: RunPorts;
  settings: RunSettings;
};

// Validates the agent's output, checks its commits, then applies the
// actions. Records the step it is in, so a failure names it.
const applyResult = async <Output>(
  task: TaskDefinition<Output>,
  { context, result, ports, settings }: Finished,
  progress: { step: RunStep }
) => {
  progress.step = "validation";
  const output = parseOutput(task.output, result.rawOutput);
  const plan = planPush(task.actions(output, context), {
    commits: result.commits,
    checks: ports.checks,
    commitAuthor: settings.commitAuthor,
  });
  progress.step = "checks";
  await checkBeforePush(plan, settings.workdir);
  progress.step = "apply";
  await applyActions(plan.actions, {
    context,
    gitHost: ports.gitHost,
    ticketTracker: ports.ticketTracker,
    workdir: settings.workdir,
    commitAuthor: plan.commitAuthor,
  });
};

// Ends a failed run: clear in-progress, add blocked, explain in a comment.
// If even that fails, throw both errors so the CI run goes red.
const block = async <Output>(
  task: TaskDefinition<Output>,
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

const TRUSTED: readonly AuthorAssociation[] = [
  "OWNER",
  "MEMBER",
  "COLLABORATOR",
];

const isTrusted = ({
  authorAssociation,
}: {
  authorAssociation: AuthorAssociation;
}) => TRUSTED.includes(authorAssociation);

const refuseOutsider = (what: string, author: string) =>
  new PreflightError(
    `${what} was opened by ${author}, who is not an owner, member or ` +
      "collaborator of this repository. Runs only pass text by owners, " +
      "members and collaborators to the agent, so a stranger cannot instruct " +
      "it. A collaborator can restate the work in a ticket or PR of their " +
      "own and add the label there."
  );

// Checks that refuse a run before any agent is called.
const preflight = ({ pullRequest, tickets }: RunContext) => {
  if (pullRequest.isFork) {
    throw new PreflightError(
      `PR #${pullRequest.number} comes from a fork. Runs refuse fork PRs, ` +
        "because the agent would run a stranger's code with the factory's " +
        "tokens. Push the branch to this repository and add the label again."
    );
  }
  if (!isTrusted(pullRequest)) {
    throw refuseOutsider(`PR #${pullRequest.number}`, pullRequest.author);
  }
  const outsiderTicket = tickets.find((t) => !isTrusted(t));
  if (outsiderTicket) {
    throw refuseOutsider(
      `Ticket #${outsiderTicket.number}, which this PR closes,`,
      outsiderTicket.author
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
  const comments: Comment[] = [
    ...(await ticketTracker.listComments(number)),
    ...(await gitHost.listReviewComments(number)),
  ];
  return {
    pullRequest,
    diff,
    tickets,
    comments: comments.filter(isTrusted),
    sender: event.sender,
    outputInstructions: outputInstructions(task.output),
  };
};
