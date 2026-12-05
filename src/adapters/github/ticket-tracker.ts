// The ticket tracker half of the GitHub adapter. Issues and PRs share one
// number space, so labels and top-level comments on PRs go through the
// issues endpoints too.

import type { z } from "zod";
import type { Ticket, TicketTracker } from "../../core/ports.js";
import {
  type GitHubClient,
  isLabelNotThere,
  issueSchema,
  toComment,
} from "./schemas.js";

const toTicket = (issue: z.infer<typeof issueSchema>): Ticket => ({
  number: issue.number,
  title: issue.title,
  body: issue.body ?? "",
  author: issue.user?.login ?? "",
  authorAssociation: issue.author_association,
});

export const createTicketTracker = ({
  octokit,
  repo,
}: GitHubClient): TicketTracker => ({
  async getTicket(number) {
    const { data } = await octokit.rest.issues.get({
      ...repo,
      issue_number: number,
    });
    return toTicket(issueSchema.parse(data));
  },
  async addLabel(number, label) {
    await octokit.rest.issues.addLabels({
      ...repo,
      issue_number: number,
      labels: [label],
    });
  },
  async removeLabel(number, label) {
    try {
      await octokit.rest.issues.removeLabel({
        ...repo,
        issue_number: number,
        name: label,
      });
    } catch (error) {
      if (!isLabelNotThere(error)) throw error;
    }
  },
  async addComment(number, body) {
    await octokit.rest.issues.createComment({
      ...repo,
      issue_number: number,
      body,
    });
  },
  async listComments(number) {
    const data = await octokit.paginate(octokit.rest.issues.listComments, {
      ...repo,
      issue_number: number,
      per_page: 100,
    });
    return data.map(toComment);
  },
});
