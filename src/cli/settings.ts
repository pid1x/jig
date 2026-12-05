// Settings join the consumer's config file with the secrets and CI values
// the workflow sets in the environment. Parsed once, here, with every
// missing value named in one error.

import { z } from "zod";
import type { GitIdentity, ModelCredentials } from "../core/ports.js";
import type { Config } from "./config.js";

/** Which env var holds model access, per the config's `model.access`. */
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
  GITHUB_SERVER_URL: z.string().optional(),
  GITHUB_RUN_ID: z.string().optional(),
  GITHUB_RUN_ATTEMPT: z.string().optional(),
  FACTORY_GIT_AUTHOR_NAME: z.string().min(1).optional(),
  FACTORY_GIT_AUTHOR_EMAIL: z.string().min(1).optional(),
  FACTORY_BOT_LOGIN: z.string().min(1).optional(),
});

type GitIdentityPart = "FACTORY_GIT_AUTHOR_NAME" | "FACTORY_GIT_AUTHOR_EMAIL";

// Refuses an env that sets `other` without `missing`.
const bothIdentityParts = (
  missing: GitIdentityPart,
  other: GitIdentityPart
): [
  check: (env: z.infer<typeof baseSchema>) => boolean,
  params: { path: string[]; message: string },
] => [
  (env) => env[other] === undefined || env[missing] !== undefined,
  {
    path: [missing],
    message: `${missing} is not set; set both parts of the git identity or neither`,
  },
];

const settingsSchema = baseSchema
  .refine(
    ...bothIdentityParts("FACTORY_GIT_AUTHOR_EMAIL", "FACTORY_GIT_AUTHOR_NAME")
  )
  .refine(
    ...bothIdentityParts("FACTORY_GIT_AUTHOR_NAME", "FACTORY_GIT_AUTHOR_EMAIL")
  );

export type Settings = {
  githubToken: string;
  owner: string;
  repo: string;
  eventName: string;
  eventPath: string;
  model: string;
  credentials: ModelCredentials;
  labels: Config["labels"];
  /** Link to the CI run page, for comments. */
  runUrl: string | undefined;
  /** The CI run and attempt, unique per run; undefined outside CI. */
  runId: string | undefined;
  /** The consumer's checks, run before the run pushes commits. */
  checkCommand: string | undefined;
  /** The factory's git identity, author of commits the run pushes. */
  commitAuthor: GitIdentity | undefined;
  /** Globs of the paths no run may change. */
  protectedPaths: readonly string[];
  /** The factory's own bot on the git host; runs trust PRs it opened. */
  botLogin: string | undefined;
};

export const readSettings = (
  env: Record<string, string | undefined>,
  config: Config
): Settings => {
  const tokenName = MODEL_TOKEN_ENV[config.model.access];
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
  const values = parsed.data;
  const slash = values.GITHUB_REPOSITORY.indexOf("/");
  return {
    githubToken: values.FACTORY_GITHUB_TOKEN,
    owner: values.GITHUB_REPOSITORY.slice(0, slash),
    repo: values.GITHUB_REPOSITORY.slice(slash + 1),
    eventName: values.GITHUB_EVENT_NAME,
    eventPath: values.GITHUB_EVENT_PATH,
    model: config.model.name,
    credentials: { name: tokenName, value: token.data },
    labels: config.labels,
    runUrl:
      values.GITHUB_SERVER_URL && values.GITHUB_RUN_ID
        ? `${values.GITHUB_SERVER_URL}/${values.GITHUB_REPOSITORY}/actions/runs/${values.GITHUB_RUN_ID}`
        : undefined,
    runId: values.GITHUB_RUN_ID
      ? `${values.GITHUB_RUN_ID}-${values.GITHUB_RUN_ATTEMPT ?? "1"}`
      : undefined,
    checkCommand: config.checkCommand,
    commitAuthor:
      // Stryker disable next-line LogicalOperator: the schema refuses half an identity, so || and && agree
      values.FACTORY_GIT_AUTHOR_NAME && values.FACTORY_GIT_AUTHOR_EMAIL
        ? {
            name: values.FACTORY_GIT_AUTHOR_NAME,
            email: values.FACTORY_GIT_AUTHOR_EMAIL,
          }
        : undefined,
    protectedPaths: config.protectedPaths,
    botLogin: values.FACTORY_BOT_LOGIN,
  };
};
