import type { PullRequestContext } from "../../core/task.js";

const ticketSection = ({ tickets }: PullRequestContext): string =>
  tickets.length === 0
    ? "This PR closes no ticket. Judge it against its own description."
    : tickets
        .map(
          (ticket) =>
            `### Ticket #${ticket.number}: ${ticket.title}\n\n${ticket.body}`
        )
        .join("\n\n");

const commentSection = ({ comments }: PullRequestContext): string =>
  comments.length === 0
    ? "No comments yet."
    : comments
        .map((comment) => `- ${comment.author}: ${comment.body}`)
        .join("\n");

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

Fix every finding that needs no human decision, as one commit per finding:
change only the files that finding needs, then \`git add\` and \`git commit\`
them before you start the next one. Write any commit message; the run
replaces it with the finding you report. Report every commit you made in
\`fixes\`, with its full SHA and the finding it fixes, written as an
imperative sentence (e.g. "Return early when the list is empty").
Leave findings that need a human decision unfixed, and report each in
\`decisions\` with its file and line, so the run can comment on that line.
The line is the line number in the file as it stands after your fixes, and
it must be a line the PR's diff shows (added or context).

Never push, rewrite or amend a commit, and never post to GitHub. The run
checks and pushes your commits and posts the verdict.

Answer "pass" only if, with your fixes, the PR is ready for a human to
merge. Otherwise answer "fail" and give each remaining finding as its own
reason, with file and line.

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
