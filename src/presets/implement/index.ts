// The implement task: turn a ticket in the ticket format into a draft PR
// that closes it, built test-first on a fresh branch and green on the
// consumer's checks. Built with the same task-definition API a consumer
// would use.

import { z } from "zod";
import { defineTask, type TaskDefinition } from "../../core/task.js";
import { blockersOf } from "./format.js";
import { implementPreflight } from "./preflight.js";
import { implementPrompt } from "./prompt.js";
import { DEFAULT_REVIEW_OPTIONS } from "../review/index.js";
import { DEFAULT_STANDARDS } from "../shared.js";

export const pullRequestSchema = z.object({
  commits: z
    .array(
      z.object({
        sha: z.string().min(1).describe("SHA of a commit you made"),
        message: z.string().min(1).describe("Its commit message"),
      })
    )
    .describe("Every commit you made, oldest first"),
  title: z.string().min(1).describe("Title of the PR, an imperative sentence"),
  summary: z
    .string()
    .min(1)
    .describe(
      "What the PR changes and how each acceptance criterion is tested"
    ),
});

export type ImplementedPullRequest = z.infer<typeof pullRequestSchema>;

export type ImplementOptions = {
  /** Label that starts an implement run on a ticket. */
  triggerLabel?: string;
  /** Label added to the PR so the review task starts on it. */
  reviewLabel?: string;
  /** Files in the consumer's checkout that hold its coding standards and agent instructions. */
  standards?: readonly string[];
};

export const DEFAULT_IMPLEMENT_OPTIONS = {
  triggerLabel: "agent:implement",
  reviewLabel: DEFAULT_REVIEW_OPTIONS.triggerLabel,
  standards: DEFAULT_STANDARDS,
} satisfies Required<ImplementOptions>;

export const implementTask = (
  options: ImplementOptions = {}
): TaskDefinition<ImplementedPullRequest, "ticket"> => {
  const { triggerLabel, reviewLabel, standards } = {
    ...DEFAULT_IMPLEMENT_OPTIONS,
    ...options,
  };
  return defineTask({
    name: "implement",
    trigger: {
      // Stryker disable next-line StringLiteral: the Trigger type allows only "label-added" and no run reads the kind, so tsc alone rejects any other literal
      kind: "label-added",
      subject: "ticket",
      label: triggerLabel,
    },
    preflight: implementPreflight,
    blockedBy: blockersOf,
    prompt: (context) => implementPrompt(context, standards),
    output: pullRequestSchema,
    actions: ({ commits, title, summary }, { ticket }) => [
      {
        kind: "open-draft-pull-request",
        title,
        body: `${summary}\n\nCloses #${ticket.number}`,
        labels: [reviewLabel],
        commits,
      },
    ],
  });
};
