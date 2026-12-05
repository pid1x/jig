// Settings come from the environment the consumer's workflow sets. Parsed
// once, here, with every missing value named in one error.

import { z } from "zod";
import type { ModelCredentials } from "../core/ports.js";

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
  FACTORY_CHECK_COMMAND: z.string().min(1).default("npm run check"),
  FACTORY_LABEL_BLOCKED: z.string().min(1).default("agent:blocked"),
  GITHUB_SERVER_URL: z.string().optional(),
  GITHUB_RUN_ID: z.string().optional(),
  GITHUB_RUN_ATTEMPT: z.string().optional(),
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
  /** Shell command that runs the consumer's checks. */
  checkCommand: string;
  /** Where the checkout pushes to. */
  remoteUrl: string;
  /** Link to the CI run page, for comments. */
  runUrl: string | undefined;
  /** The CI run and attempt, unique per run; undefined outside CI. */
  runId: string | undefined;
};

export const readSettings = (
  env: Record<string, string | undefined>
): Settings => {
  const access =
    env.FACTORY_MODEL_ACCESS === "api-key" ? "api-key" : "oauth-token";
  const tokenName = MODEL_TOKEN_ENV[access];
  const parsed = baseSchema.safeParse(env);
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
    checkCommand: s.FACTORY_CHECK_COMMAND,
    remoteUrl: `${s.GITHUB_SERVER_URL ?? "https://github.com"}/${s.GITHUB_REPOSITORY}.git`,
    runUrl:
      s.GITHUB_SERVER_URL && s.GITHUB_RUN_ID
        ? `${s.GITHUB_SERVER_URL}/${s.GITHUB_REPOSITORY}/actions/runs/${s.GITHUB_RUN_ID}`
        : undefined,
    runId: s.GITHUB_RUN_ID
      ? `${s.GITHUB_RUN_ID}-${s.GITHUB_RUN_ATTEMPT ?? "1"}`
      : undefined,
  };
};
