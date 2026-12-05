// Settings come from the environment the consumer's workflow sets. Parsed
// once, here, with every missing value named in one error.

import { z } from "zod";
import type { GitIdentity, ModelCredentials } from "../core/ports.js";

/** Which env var holds model access, per FACTORY_MODEL_ACCESS. */
const MODEL_TOKEN_ENV = {
  "oauth-token": "CLAUDE_CODE_OAUTH_TOKEN",
  "api-key": "ANTHROPIC_API_KEY",
} as const;

/** Env vars holding secrets; the CLI removes them before the agent starts. */
export const SECRET_ENV_NAMES = [
  "FACTORY_GITHUB_TOKEN",
  "GITHUB_TOKEN",
  "GH_TOKEN",
  ...Object.values(MODEL_TOKEN_ENV),
];

const required = (name: string) =>
  z.string({ error: `${name} is not set` }).min(1, `${name} is empty`);

const baseSchema = z.object({
  FACTORY_GITHUB_TOKEN: required("FACTORY_GITHUB_TOKEN"),
  GITHUB_REPOSITORY: required("GITHUB_REPOSITORY").regex(
    /^[^/]+\/[^/]+$/,
    "GITHUB_REPOSITORY must look like owner/repo"
  ),
  GITHUB_EVENT_NAME: required("GITHUB_EVENT_NAME"),
  GITHUB_EVENT_PATH: required("GITHUB_EVENT_PATH"),
  FACTORY_MODEL: required("FACTORY_MODEL"),
  FACTORY_MODEL_ACCESS: z
    .enum(["oauth-token", "api-key"])
    .default("oauth-token"),
  FACTORY_LABEL_IN_PROGRESS: z.string().min(1).default("agent:in-progress"),
  FACTORY_LABEL_REVIEW: z.string().min(1).default("agent:review"),
  FACTORY_LABEL_IMPLEMENT: z.string().min(1).default("agent:implement"),
  FACTORY_LABEL_BLOCKED: z.string().min(1).default("agent:blocked"),
  GITHUB_SERVER_URL: z.string().optional(),
  GITHUB_RUN_ID: z.string().optional(),
  GITHUB_RUN_ATTEMPT: z.string().optional(),
  FACTORY_CHECK_COMMAND: z.string().min(1).optional(),
  FACTORY_GIT_AUTHOR_NAME: z.string().min(1).optional(),
  FACTORY_GIT_AUTHOR_EMAIL: z.string().min(1).optional(),
});

const settingsSchema = baseSchema.superRefine((env, context) => {
  const name = env.FACTORY_GIT_AUTHOR_NAME;
  const email = env.FACTORY_GIT_AUTHOR_EMAIL;
  if ((name === undefined) === (email === undefined)) return;
  const missing = name ? "FACTORY_GIT_AUTHOR_EMAIL" : "FACTORY_GIT_AUTHOR_NAME";
  context.addIssue({
    code: "custom",
    path: [missing],
    message: `${missing} is not set; set both parts of the git identity or neither`,
  });
});

export type Settings = {
  githubToken: string;
  owner: string;
  repo: string;
  eventName: string;
  eventPath: string;
  model: string;
  credentials: ModelCredentials;
  labels: {
    inProgress: string;
    review: string;
    implement: string;
    blocked: string;
  };
  /** Link to the CI run page, for comments. */
  runUrl: string | undefined;
  /** The CI run and attempt, unique per run; undefined outside CI. */
  runId: string | undefined;
  /** The consumer's checks, run before the run pushes commits. */
  checkCommand: string | undefined;
  /** The factory's git identity, author of commits the run pushes. */
  commitAuthor: GitIdentity | undefined;
};

export const readSettings = (
  env: Record<string, string | undefined>
): Settings => {
  const access =
    env.FACTORY_MODEL_ACCESS === "api-key" ? "api-key" : "oauth-token";
  const tokenName = MODEL_TOKEN_ENV[access];
  const parsed = settingsSchema.safeParse(env);
  const token = required(tokenName).safeParse(env[tokenName]);
  if (!parsed.success || !token.success) {
    const problems = [
      ...(parsed.success ? [] : [z.prettifyError(parsed.error)]),
      ...(token.success ? [] : [z.prettifyError(token.error)]),
    ];
    throw new Error(
      `The factory is missing settings. Set them in the workflow:\n${problems.join("\n")}`
    );
  }
  const s = parsed.data;
  const [owner = "", repo = ""] = s.GITHUB_REPOSITORY.split("/");
  return {
    githubToken: s.FACTORY_GITHUB_TOKEN,
    owner,
    repo,
    eventName: s.GITHUB_EVENT_NAME,
    eventPath: s.GITHUB_EVENT_PATH,
    model: s.FACTORY_MODEL,
    credentials: { name: tokenName, value: token.data },
    labels: {
      inProgress: s.FACTORY_LABEL_IN_PROGRESS,
      review: s.FACTORY_LABEL_REVIEW,
      implement: s.FACTORY_LABEL_IMPLEMENT,
      blocked: s.FACTORY_LABEL_BLOCKED,
    },
    runUrl:
      s.GITHUB_SERVER_URL && s.GITHUB_RUN_ID
        ? `${s.GITHUB_SERVER_URL}/${s.GITHUB_REPOSITORY}/actions/runs/${s.GITHUB_RUN_ID}`
        : undefined,
    runId: s.GITHUB_RUN_ID
      ? `${s.GITHUB_RUN_ID}-${s.GITHUB_RUN_ATTEMPT ?? "1"}`
      : undefined,
    checkCommand: s.FACTORY_CHECK_COMMAND,
    commitAuthor:
      s.FACTORY_GIT_AUTHOR_NAME && s.FACTORY_GIT_AUTHOR_EMAIL
        ? { name: s.FACTORY_GIT_AUTHOR_NAME, email: s.FACTORY_GIT_AUTHOR_EMAIL }
        : undefined,
  };
};
