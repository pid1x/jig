// The checks implement runs before calling the agent: a ticket gets at most
// one open PR, and waits for the tickets that block it. The ticket tracker
// links every "#N" in the failure comment.

import { PreflightError } from "../../core/context.js";
import type { TicketContext } from "../../core/task.js";
import { requireTicketFormat } from "./format.js";

const refuseDuplicate = ({ ticket, openPullRequests }: TicketContext) => {
  const [open] = openPullRequests;
  if (open === undefined) return;
  throw new PreflightError(
    `PR #${open} is already open and closes ticket #${ticket.number}. ` +
      "Implement opens at most one PR per ticket. Finish or close that PR " +
      "first."
  );
};

const refuseBlocked = ({ ticket, openBlockers }: TicketContext) => {
  if (openBlockers.length === 0) return;
  const blockers = openBlockers.map((number) => `#${number}`).join(", ");
  const which = openBlockers.length === 1 ? "which is" : "which are";
  throw new PreflightError(
    `Ticket #${ticket.number} is blocked by ${blockers}, ${which} still ` +
      'open. Implement waits until every ticket under "Blocked by" is ' +
      "closed, so work lands in order."
  );
};

export const implementPreflight = (context: TicketContext): void => {
  requireTicketFormat(context.ticket);
  refuseDuplicate(context);
  refuseBlocked(context);
};
