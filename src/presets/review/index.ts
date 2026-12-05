// The review task: read a PR's diff against the consumer's coding standards
// and the ticket it closes, then post a verdict. Built with the same
// task-definition API a consumer would use.

import { z } from "zod";
import { defineTask, type TaskDefinition } from "../../core/task.js";
import { reviewPrompt } from "./prompt.js";

export const verdictSchema = z.object({
  verdict: z
    .enum(["pass", "fail"])
    .describe("pass if the PR may go to a human for merging, else fail"),
  reasons: z
    .array(z.string().min(1))
    .min(1)
    .describe("Why, one finding or observation per entry"),
});

export type Verdict = z.infer<typeof verdictSchema>;

export type ReviewOptions = {
  /** Label that starts a review run on a PR. */
  triggerLabel?: string;
  /** Files in the consumer's checkout that hold its coding standards and agent instructions. */
  standards?: string[];
};

export const DEFAULT_REVIEW_OPTIONS = {
  triggerLabel: "agent:review",
  standards: ["CODING_STANDARDS.md", "AGENTS.md"],
} satisfies Required<ReviewOptions>;

export const verdictComment = ({ verdict, reasons }: Verdict): string =>
  [`**Review verdict: ${verdict}**`, "", ...reasons.map((r) => `- ${r}`)].join(
    "\n"
  );

export const reviewTask = (
  options: ReviewOptions = {}
): TaskDefinition<Verdict> => {
  const { triggerLabel, standards } = { ...DEFAULT_REVIEW_OPTIONS, ...options };
  return defineTask({
    name: "review",
    trigger: {
      kind: "label-added",
      subject: "pull-request",
      label: triggerLabel,
    },
    prompt: (context) => reviewPrompt(context, standards),
    output: verdictSchema,
    actions: (verdict) => [{ kind: "comment", body: verdictComment(verdict) }],
  });
};
