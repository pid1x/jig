// The ticket format: a ticket says what to build, what blocks it and when it
// is done. Implement refuses any other ticket before calling the agent.

import type { Ticket } from "../../core/ports.js";
import { PreflightError } from "../../core/context.js";

export const TICKET_SECTIONS = [
  "What to build",
  "Acceptance criteria",
  "Blocked by",
] as const;

const HEADING = /^#{1,6}\s+(.+?)\s*#*\s*$/;

// Section heading (lower-cased) -> the text under it, up to the next heading.
// A heading that appears twice gathers the text under both.
const sectionsOf = (body: string): Map<string, string> => {
  const sections = new Map<string, string>();
  let current: string | undefined;
  for (const line of body.split(/\r?\n/)) {
    const heading = HEADING.exec(line)?.[1];
    if (heading !== undefined) {
      current = heading.toLowerCase();
      continue;
    }
    // Stryker disable next-line ConditionalExpression: text above the first heading lands under an undefined key that no reader asks for
    if (current !== undefined) {
      sections.set(current, `${sections.get(current) ?? ""}${line}\n`);
    }
  }
  return sections;
};

/** Ticket numbers ("#16") under the ticket's "Blocked by" heading. */
export const blockersOf = ({ body }: Ticket): number[] => {
  const text = sectionsOf(body).get("blocked by");
  return [...(text?.matchAll(/#(\d+)\b/g) ?? [])].map((match) =>
    Number(match[1])
  );
};

const quoted = (names: readonly string[]) =>
  names.map((name) => `"${name}"`).join(", ");

export const requireTicketFormat = ({ number, body }: Ticket): void => {
  const sections = sectionsOf(body);
  const missing = TICKET_SECTIONS.filter(
    (name) => (sections.get(name.toLowerCase()) ?? "").trim() === ""
  );
  if (missing.length === 0) return;
  throw new PreflightError(
    `Ticket #${number} does not have the ticket format: it lacks ` +
      `${quoted(missing)}. Implement only starts on a ticket that says what ` +
      "to build, what blocks it and when it is done. Give the ticket a " +
      `heading with text under it for each of ${quoted(TICKET_SECTIONS)} ` +
      '(write "None" under "Blocked by" if nothing blocks it).'
  );
};
