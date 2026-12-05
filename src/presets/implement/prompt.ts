import type { TicketContext } from "../../core/task.js";

const commentSection = ({ comments }: TicketContext): string =>
  comments.length === 0
    ? "No comments."
    : comments
        .map((comment) => `- ${comment.author}: ${comment.body}`)
        .join("\n");

export const implementPrompt = (
  context: TicketContext,
  standards: string[]
): string => {
  const { ticket } = context;
  return `You are implementing ticket #${ticket.number} in the checkout you are in.

Work test-first against the acceptance criteria: for each criterion, write a
failing test, then the least code that makes it pass. Every criterion ends up
covered by a test. Do only what the ticket asks.

Follow the coding standards and agent instructions in these files of the
checkout (skip any that do not exist):
${standards.map((file) => `- ${file}`).join("\n")}

Commit your work on the current branch as you go, one commit per step, with
messages in the checkout's style. Leave nothing uncommitted. Do not push,
rewrite history, open PRs or post to GitHub: the run checks your commits
with the consumer's checks, pushes them to a new branch and opens the PR
itself. List every commit you made, with its message, in your output.

## Ticket #${ticket.number}: ${ticket.title}

${ticket.body}

## Comments on the ticket by its maintainers

${commentSection(context)}

## Output

${context.outputInstructions}
`;
};
