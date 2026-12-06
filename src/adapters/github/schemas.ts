// The shapes of GitHub's API responses, parsed with zod at this edge, and
// the mapping from them to the port types.

import type { Octokit } from "@octokit/rest";
import { z } from "zod";
import type { AuthorAssociation, Comment } from "../../core/ports.js";

/** What both halves of the adapter need to call the API for one repo. */
export type GitHubClient = {
  octokit: Octokit;
  repo: { owner: string; repo: string };
};

const ASSOCIATIONS = [
  "OWNER",
  "MEMBER",
  "COLLABORATOR",
  "CONTRIBUTOR",
  "FIRST_TIME_CONTRIBUTOR",
  "FIRST_TIMER",
  "MANNEQUIN",
  "NONE",
] as const satisfies readonly AuthorAssociation[];

// A value GitHub adds later counts as an outsider's, never as trusted.
const associationSchema = z.enum(ASSOCIATIONS).catch("NONE");

const userSchema = z.object({ login: z.string() }).nullable();

const commentSchema = z.object({
  body: z.string().nullable(),
  user: userSchema,
  author_association: associationSchema,
});

export const toComment = (data: unknown): Comment => {
  const comment = commentSchema.parse(data);
  return {
    author: comment.user?.login ?? "",
    authorAssociation: comment.author_association,
    body: comment.body ?? "",
  };
};

export const pullSchema = z.object({
  number: z.number(),
  title: z.string(),
  body: z.string().nullable(),
  user: userSchema,
  author_association: associationSchema,
  head: z.object({
    ref: z.string(),
    sha: z.string(),
    repo: z.object({ full_name: z.string() }).nullable(),
  }),
  base: z.object({
    ref: z.string(),
    repo: z.object({ full_name: z.string() }),
  }),
});

export const closingSchema = z.object({
  repository: z.object({
    pullRequest: z.object({
      closingIssuesReferences: z.object({
        nodes: z.array(z.object({ number: z.number() })),
      }),
    }),
  }),
});

export const issueSchema = z.object({
  number: z.number(),
  title: z.string(),
  body: z.string().nullable(),
  user: userSchema,
  author_association: associationSchema,
});

export const issueStateSchema = z.object({
  state: z.enum(["open", "closed"]),
});

// GitHub answers 404 both for a label the issue does not have and for an
// issue that does not exist; only the first counts as already removed.
const labelNotThereSchema = z.object({
  status: z.literal(404),
  response: z.object({
    data: z.object({ message: z.literal("Label does not exist") }),
  }),
});

export const isLabelNotThere = (error: unknown) =>
  labelNotThereSchema.safeParse(error).success;
