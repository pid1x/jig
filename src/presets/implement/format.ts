// The ticket format: a ticket says what to build, what blocks it and when it
// is done. Implement refuses any other ticket before calling the agent.

import type { Ticket } from "../../core/ports.js";
import { PreflightError } from "../../core/run.js";

export const TICKET_SECTIONS = [
  "What to build",
  "Acceptance criteria",
  "Blocked by",
] as const;

const HEADING = /^#{1,6}\s+(.+?)\s*#*\s*$/;

// Section heading (lower-cased) → whether any text follows it before the
// next heading.
const sectionsOf = (body: string): Map<string, boolean> => {
  const sections = new Map<string, boolean>();
  let current: string | undefined;
  for (const line of body.split(/\r?\n/)) {
    const heading = HEADING.exec(line);
    if (heading) {
      current = (heading[1] ?? "").toLowerCase();
      sections.set(current, sections.get(current) ?? false);
    } else if (current !== undefined && line.trim() !== "") {
      sections.set(current, true);
    }
  }
  return sections;
};

const quoted = (names: readonly string[]) =>
  names.map((n) => `"${n}"`).join(", ");

export const requireTicketFormat = ({ number, body }: Ticket): void => {
  const sections = sectionsOf(body);
  const missing = TICKET_SECTIONS.filter(
    (name) => sections.get(name.toLowerCase()) !== true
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
