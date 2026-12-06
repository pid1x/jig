// Opens a draft PR from a pushed branch against the repository's default
// branch.

import { z } from "zod";
import type { DraftPullRequest } from "../../core/ports.js";
import type { GitHubClient } from "./schemas.js";

const repositorySchema = z.object({ default_branch: z.string() });

const createdSchema = z.object({ number: z.number() });

export const openDraftPullRequest = async (
  { octokit, repo }: GitHubClient,
  { head, title, body }: DraftPullRequest
): Promise<number> => {
  const { data: repository } = await octokit.rest.repos.get(repo);
  const { data } = await octokit.rest.pulls.create({
    ...repo,
    head,
    base: repositorySchema.parse(repository).default_branch,
    title,
    body,
    draft: true,
  });
  return createdSchema.parse(data).number;
};
