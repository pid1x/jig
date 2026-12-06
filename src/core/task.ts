// The task-definition API: a task is a trigger, a prompt, a schema for the
// agent's structured output, and the actions applied once that output
// validates. The agent never writes to the git host or ticket tracker; core
// applies the actions.

import type { z } from "zod";
import type {
  Comment,
  CommitToPush,
  LineComment,
  PullRequest,
  Ticket,
} from "./ports.js";

/** What a run works on. */
export type SubjectKind = "pull-request" | "ticket";

/** A run starts when someone adds `label` to a subject of this kind. */
export type LabelAddedTrigger<Subject extends SubjectKind = SubjectKind> = {
  subject: Subject;
  label: string;
};

export type Trigger = LabelAddedTrigger;

export type LabelAddedEvent = {
  kind: "label-added";
  subject: { kind: SubjectKind; number: number };
  label: string;
  /** The human who added the label. */
  sender: { login: string; id: number };
};

export type TriggerEvent = LabelAddedEvent;

type CommonContext = {
  /**
   * Comments on the subject by owners, members and collaborators. Comments
   * by anyone else never reach the task.
   */
  comments: Comment[];
  sender: LabelAddedEvent["sender"];
  /** How to format the structured output; put it in the prompt verbatim. */
  outputInstructions: string;
};

/** What a task on a PR sees. Comments include review comments. */
export type PullRequestContext = CommonContext & {
  pullRequest: PullRequest;
  diff: string;
  /** Tickets the PR closes. */
  tickets: Ticket[];
};

/** What a task on a ticket sees. */
export type TicketContext = CommonContext & {
  ticket: Ticket;
  /** Open PRs that already close the ticket. */
  openPullRequests: number[];
  /** Tickets the task's `blockedBy` names that are still open. */
  openBlockers: number[];
};

export type ContextOf<Subject extends SubjectKind> = Subject extends "ticket"
  ? TicketContext
  : PullRequestContext;

/** A change core applies after the output validates. */
export type Action =
  /** A comment on the subject. */
  | { kind: "comment"; body: string }
  /**
   * Push commits the agent made to the PR branch, one per entry. Core adds a
   * Co-authored-by trailer naming the human who triggered the run.
   */
  | { kind: "push-commits"; commits: CommitToPush[] }
  /** Comment on lines of the PR's diff, as one review. */
  | { kind: "review-comments"; comments: LineComment[] }
  /** Mark a draft PR ready, so it is the human's turn. */
  | { kind: "mark-ready" }
  /**
   * Push commits the agent made to a fresh branch for this run (with the
   * same trailer), open a draft PR from it and add the labels to that PR.
   */
  | {
      kind: "open-draft-pull-request";
      title: string;
      body: string;
      labels: string[];
      commits: CommitToPush[];
    };

/** An action that pushes commits: every action with a `commits` field. */
export type PushingAction = Extract<Action, { commits: CommitToPush[] }>;

export const isPushingAction = (action: Action): action is PushingAction =>
  "commits" in action;

export type TaskDefinition<
  Output,
  Subject extends SubjectKind = "pull-request",
> = {
  name: string;
  trigger: LabelAddedTrigger<Subject>;
  /**
   * Task-specific checks before the agent is called. Throw a PreflightError
   * whose message says what is wrong and how to fix it; the run blocks.
   */
  preflight?: (context: ContextOf<Subject>) => void;
  /**
   * Tickets that must be closed before a task on this ticket starts. Core
   * loads which are still open into the context's `openBlockers`.
   */
  blockedBy?: (ticket: Ticket) => number[];
  prompt: (context: ContextOf<Subject>) => string;
  output: z.ZodType<Output>;
  actions: (output: Output, context: ContextOf<Subject>) => Action[];
};

/** A task on any subject, as the run entry takes it. */
export type AnyTask<Output> =
  TaskDefinition<Output, "pull-request"> | TaskDefinition<Output, "ticket">;

export const defineTask = <
  Output,
  Subject extends SubjectKind = "pull-request",
>(
  task: TaskDefinition<Output, Subject>
): TaskDefinition<Output, Subject> => task;
