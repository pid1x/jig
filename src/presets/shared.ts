// What the presets share: the files a task reads the consumer's standards
// from, and how a prompt lists the maintainers' comments.

import type { Comment } from "../core/ports.js";

/** Files in the consumer's checkout that hold its coding standards and agent instructions. */
export const DEFAULT_STANDARDS: readonly string[] = [
  "CODING_STANDARDS.md",
  "AGENTS.md",
];

/** The comments as a list for a prompt, one per line. */
export const commentSection = (comments: Comment[]): string =>
  comments.length === 0
    ? "No comments."
    : comments
        .map((comment) => `- ${comment.author}: ${comment.body}`)
        .join("\n");
