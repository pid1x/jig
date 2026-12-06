// The contract cases, grouped by port. A case describes the world before
// (as a fake seed and as a recording of GitHub's HTTP responses), one call
// through the ports, and the outcome both implementations must give.

import type { FakeGitHubSeed } from "../../../../../core/fakes/fake-github.js";
import type { GitHost, TicketTracker } from "../../../../../core/ports.js";
import { draftPullRequestCases } from "./draft-pull-request.js";
import { gitHostCases } from "./git-host.js";
import {
  openWorkGitHostCases,
  openWorkTicketTrackerCases,
} from "./open-work.js";
import { ticketTrackerCases } from "./ticket-tracker.js";

export type Ports = { gitHost: GitHost; ticketTracker: TicketTracker };

export type ContractCase = {
  /** The port operation under test, e.g. "getTicket". */
  operation: string;
  name: string;
  /** The world before the call, for the fake. */
  seed: FakeGitHubSeed;
  /** The same world as GitHub answered it: recordings/<recording>.json. */
  recording: string;
  act: (ports: Ports) => Promise<unknown>;
  outcome: { resolves: unknown } | { rejects: true };
};

export const contractCases: Record<keyof Ports, ContractCase[]> = {
  gitHost: [...gitHostCases, ...draftPullRequestCases, ...openWorkGitHostCases],
  ticketTracker: [...ticketTrackerCases, ...openWorkTicketTrackerCases],
};
