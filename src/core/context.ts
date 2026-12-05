// Loads what a task sees about its subject and runs the checks that refuse a
// run before any agent is called. Only text by owners, members and
// collaborators, and PRs the factory's own bot opened, reach the agent.

import { outputInstructions } from "./output.js";
import type {
  AuthorAssociation,
  Comment,
  GitHost,
  PullRequest,
  TicketTracker,
} from "./ports.js";
import type {
  Action,
  AnyTask,
  PullRequestContext,
  TaskDefinition,
  TicketContext,
  TriggerEvent,
} from "./task.js";

export class PreflightError extends Error {
  override name = "PreflightError";
}

/** A task bound to its loaded context, after every preflight check passed. */
export type PreparedTask<Output> = {
  prompt: string;
  actions: (output: Output) => Action[];
  /** The PR the run works on; undefined when it works on a ticket. */
  pullRequest: PullRequest | undefined;
};

type Sources = {
  gitHost: GitHost;
  ticketTracker: TicketTracker;
  /** The factory's own bot; PRs it opened are trusted. */
  botLogin: string | undefined;
};

export const prepareTask = async <Output>(
  task: AnyTask<Output>,
  event: TriggerEvent,
  sources: Sources
): Promise<PreparedTask<Output>> => {
  if (isTicketTask(task)) {
    const context = await loadTicketContext(task, event, sources);
    refuseOutsiderTicket(context);
    return { ...bind(task, context), pullRequest: undefined };
  }
  const context = await loadPullRequestContext(task, event, sources);
  refuseUnsafePullRequest(context, sources.botLogin);
  return { ...bind(task, context), pullRequest: context.pullRequest };
};

const isTicketTask = <Output>(
  task: AnyTask<Output>
): task is TaskDefinition<Output, "ticket"> =>
  task.trigger.subject === "ticket";

const bind = <Output, Context>(
  task: {
    preflight?: (context: Context) => void;
    prompt: (context: Context) => string;
    actions: (output: Output, context: Context) => Action[];
  },
  context: Context
): Omit<PreparedTask<Output>, "pullRequest"> => {
  task.preflight?.(context);
  return {
    prompt: task.prompt(context),
    actions: (output) => task.actions(output, context),
  };
};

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

const refuseUnsafePullRequest = (
  { pullRequest, tickets }: PullRequestContext,
  botLogin: string | undefined
) => {
  if (pullRequest.isFork) {
    throw new PreflightError(
      `PR #${pullRequest.number} comes from a fork. Runs refuse fork PRs, ` +
        "because the agent would run a stranger's code with the factory's " +
        "tokens. Push the branch to this repository and add the label again."
    );
  }
  const openedByBot = pullRequest.author === botLogin;
  if (!openedByBot && !isTrusted(pullRequest)) {
    throw refuseOutsider(`PR #${pullRequest.number}`, pullRequest.author);
  }
  const outsiderTicket = tickets.find((ticket) => !isTrusted(ticket));
  if (outsiderTicket) {
    throw refuseOutsider(
      `Ticket #${outsiderTicket.number}, which this PR closes,`,
      outsiderTicket.author
    );
  }
};

const refuseOutsiderTicket = ({ ticket }: TicketContext) => {
  if (!isTrusted(ticket)) {
    throw refuseOutsider(`Ticket #${ticket.number}`, ticket.author);
  }
};

const loadPullRequestContext = async <Output>(
  task: TaskDefinition<Output, "pull-request">,
  event: TriggerEvent,
  { gitHost, ticketTracker }: Sources
): Promise<PullRequestContext> => {
  const number = event.subject.number;
  const pullRequest = await gitHost.getPullRequest(number);
  const diff = await gitHost.getPullRequestDiff(number);
  const tickets = await Promise.all(
    pullRequest.closesTickets.map((ticket) => ticketTracker.getTicket(ticket))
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

const loadTicketContext = async <Output>(
  task: TaskDefinition<Output, "ticket">,
  event: TriggerEvent,
  { gitHost, ticketTracker }: Sources
): Promise<TicketContext> => {
  const number = event.subject.number;
  const ticket = await ticketTracker.getTicket(number);
  const comments = await ticketTracker.listComments(number);
  return {
    ticket,
    openPullRequests: await gitHost.listOpenPullRequestsClosing(number),
    openBlockers: await openOf(task.blockedBy?.(ticket) ?? [], ticketTracker),
    comments: comments.filter(isTrusted),
    sender: event.sender,
    outputInstructions: outputInstructions(task.output),
  };
};

const openOf = async (
  numbers: number[],
  ticketTracker: TicketTracker
): Promise<number[]> => {
  const open = await Promise.all(
    numbers.map((number) => ticketTracker.isOpen(number))
  );
  return numbers.filter((_, index) => open[index]);
};
