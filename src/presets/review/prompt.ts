import type { PullRequestContext } from "../../core/task.js";

const ticketSection = ({ tickets }: PullRequestContext): string =>
  tickets.length === 0
    ? "This PR closes no ticket. Judge it against its own description."
    : tickets
        .map((t) => `### Ticket #${t.number}: ${t.title}\n\n${t.body}`)
        .join("\n\n");

const commentSection = ({ comments }: PullRequestContext): string =>
  comments.length === 0
    ? "No comments yet."
    : comments.map((c) => `- ${c.author}: ${c.body}`).join("\n");

export const reviewPrompt = (
  context: PullRequestContext,
  standards: string[]
): string => {
  const { pullRequest, diff } = context;
  return `You are reviewing PR #${pullRequest.number} in the checkout you are in.

Judge two things:
1. How: does the diff follow the coding standards and agent instructions in
   these files of the checkout (skip any that do not exist)?
${standards.map((file) => `   - ${file}`).join("\n")}
2. What: does the diff do what the ticket it closes asks, and nothing else?
   Check every acceptance criterion.

Do not change, commit or push any file. Do not post to GitHub. Your only
output is the verdict below; the run posts it.

Answer "pass" only if the PR is ready for a human to merge. Otherwise answer
"fail" and give each finding as its own reason, with file and line.

## PR #${pullRequest.number}: ${pullRequest.title}

${pullRequest.body}

## The ticket it closes

${ticketSection(context)}

## Comments on the PR by its maintainers

${commentSection(context)}

## Diff against ${pullRequest.baseRef}

\`\`\`diff
${diff}
\`\`\`

## Output

${context.outputInstructions}
`;
};
