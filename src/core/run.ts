// The run lifecycle, the core run entry:
// remove trigger label → add in-progress label → preflight → agent →
// validate output → apply actions → remove in-progress label.

import { OUTPUT_TAG, outputInstructions, parseOutput } from "./output.js";
import type {
  Agent,
  AuthorAssociation,
  Comment,
  GitHost,
  Logger,
  ModelCredentials,
  TicketTracker,
} from "./ports.js";
import type {
  Action,
  RunContext,
  TaskDefinition,
  TriggerEvent,
} from "./task.js";

export type RunSettings = {
  /** Checkout of the subject the agent works in. */
  workdir: string;
  model: string;
  credentials: ModelCredentials;
  labels: { inProgress: string };
};

export type RunPorts = {
  gitHost: GitHost;
  ticketTracker: TicketTracker;
  agent: Agent;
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
    await applyActions(task.actions(output, context), number, ticketTracker);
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

const applyActions = async (
  actions: Action[],
  number: number,
  ticketTracker: TicketTracker
) => {
  for (const action of actions) {
    await ticketTracker.addComment(number, action.body);
  }
};
