// The review task: read a PR's diff against the consumer's coding standards
// and the ticket it closes, then post a verdict. Built with the same
// task-definition API a consumer would use.

import { z } from "zod";
import { defineTask, type TaskDefinition } from "../../core/task.js";
import { DEFAULT_STANDARDS } from "../shared.js";
import { reviewPrompt } from "./prompt.js";

export const verdictSchema = z.object({
  verdict: z
    .enum(["pass", "fail"])
    .describe("pass if the PR may go to a human for merging, else fail"),
  reasons: z
    .array(z.string().min(1))
    .min(1)
    .describe("Why, one finding or observation per entry"),
  fixes: z
    .array(
      z.object({
        commit: z.string().min(1).describe("Full SHA of the fix commit"),
        finding: z
          .string()
          .min(1)
          .describe("The finding it fixes, as an imperative sentence"),
      })
    )
    .default([])
    .describe("One entry per commit you made, one commit per finding"),
  decisions: z
    .array(
      z.object({
        path: z.string().min(1).describe("File the finding concerns"),
        line: z
          .number()
          .int()
          .positive()
          .describe(
            "Line in the file as it is after your fixes; must be a changed or context line of the PR's diff"
          ),
        finding: z
          .string()
          .min(1)
          .describe("What needs a human decision, and the options you see"),
      })
    )
    .default([])
    .describe(
      "Findings that need a human decision; each becomes an inline comment"
    ),
});

export type Verdict = z.infer<typeof verdictSchema>;

export type ReviewOptions = {
  /** Label that starts a review run on a PR. */
  triggerLabel?: string;
  /** Files in the consumer's checkout that hold its coding standards and agent instructions. */
  standards?: readonly string[];
};

export const DEFAULT_REVIEW_OPTIONS = {
  triggerLabel: "agent:review",
  standards: DEFAULT_STANDARDS,
} satisfies Required<ReviewOptions>;

export const verdictComment = ({ verdict, reasons }: Verdict): string =>
  [
    `**Review verdict: ${verdict}**`,
    "",
    ...reasons.map((reason) => `- ${reason}`),
  ].join("\n");

export const reviewTask = (
  options: ReviewOptions = {}
): TaskDefinition<Verdict> => {
  const { triggerLabel, standards } = { ...DEFAULT_REVIEW_OPTIONS, ...options };
  return defineTask({
    name: "review",
    trigger: {
      // Stryker disable next-line StringLiteral: the Trigger type allows only "label-added" and no run reads the kind, so tsc alone rejects any other literal
      kind: "label-added",
      subject: "pull-request",
      label: triggerLabel,
    },
    prompt: (context) => reviewPrompt(context, standards),
    output: verdictSchema,
    // Fixes land first, so the inline comments and the verdict speak about
    // the PR as it now stands. Ready comes last: a run that fails earlier
    // leaves the PR draft.
    actions: (verdict) => [
      {
        kind: "push-commits",
        commits: verdict.fixes.map((fix) => ({
          sha: fix.commit,
          message: fix.finding,
        })),
      },
      {
        kind: "review-comments",
        comments: verdict.decisions.map(({ path, line, finding }) => ({
          path,
          line,
          body: finding,
        })),
      },
      { kind: "comment", body: verdictComment(verdict) },
      { kind: "mark-ready" },
    ],
  });
};
