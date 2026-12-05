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

export type LabelAddedTrigger = {
  kind: "label-added";
  subject: "pull-request";
  label: string;
};

export type Trigger = LabelAddedTrigger;

export type LabelAddedEvent = {
  kind: "label-added";
  subject: { kind: "pull-request"; number: number };
  label: string;
  /** The human who added the label. */
  sender: { login: string; id: number };
};

export type TriggerEvent = LabelAddedEvent;

/** What a task's prompt and actions see about the subject of the run. */
export type RunContext = {
  pullRequest: PullRequest;
  diff: string;
  /** Tickets the PR closes. */
  tickets: Ticket[];
  /**
   * Top-level and review comments on the PR by owners, members and
   * collaborators. Comments by anyone else never reach the task.
   */
  comments: Comment[];
  sender: LabelAddedEvent["sender"];
  /** How to format the structured output; put it in the prompt verbatim. */
  outputInstructions: string;
};

/** A change core applies to the subject after the output validates. */
export type Action =
  | { kind: "comment"; body: string }
  /**
   * Push commits the agent made to the PR branch, one per entry. Core adds a
   * Co-authored-by trailer naming the human who triggered the run.
   */
  | { kind: "push-commits"; commits: CommitToPush[] }
  /** Comment on lines of the PR's diff, as one review. */
  | { kind: "review-comments"; comments: LineComment[] }
  /** Mark a draft PR ready, so it is the human's turn. */
  | { kind: "mark-ready" };

export type TaskDefinition<Output> = {
  name: string;
  trigger: Trigger;
  prompt: (context: RunContext) => string;
  output: z.ZodType<Output>;
  actions: (output: Output, context: RunContext) => Action[];
};

export const defineTask = <Output>(
  task: TaskDefinition<Output>
): TaskDefinition<Output> => task;
