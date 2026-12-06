// GitHub as the git host and the ticket tracker. Issues and PRs share one
// number space, so labels and top-level comments on PRs go through the
// issues endpoints. API responses are parsed with zod at this edge.

import { Octokit } from "@octokit/rest";
import type { GitHost, TicketTracker } from "../../core/ports.js";
import { createGitHost } from "./git-host.js";
import type { GitHubClient } from "./schemas.js";
import { createTicketTracker } from "./ticket-tracker.js";

export type GitHubAdapterOptions = {
  /** Installation token of the factory's GitHub App. */
  token: string;
  owner: string;
  repo: string;
  /** Replaces the global fetch; for tests. */
  fetch?: typeof globalThis.fetch;
  /** Where commits are pushed; defaults to the repository on github.com. */
  remoteUrl?: string;
};

export const createGitHubAdapter = (
  options: GitHubAdapterOptions
): { gitHost: GitHost; ticketTracker: TicketTracker } => {
  const client: GitHubClient = {
    octokit: new Octokit({
      auth: options.token,
      userAgent: "software-factory",
      request: options.fetch ? { fetch: options.fetch } : {},
    }),
    repo: { owner: options.owner, repo: options.repo },
  };
  return {
    gitHost: createGitHost(client, {
      token: options.token,
      remoteUrl:
        options.remoteUrl ??
        `https://github.com/${options.owner}/${options.repo}.git`,
    }),
    ticketTracker: createTicketTracker(client),
  };
};
