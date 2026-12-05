// The consumer's config file: labels, checks and model access. Parsed once,
// here. Secrets never go in it; they stay in the environment.

import { readFile } from "node:fs/promises";
import { z } from "zod";
import { DEFAULT_PROTECTED_PATHS } from "../core/gates.js";

const label = (fallback: string) => z.string().min(1).default(fallback);

const configSchema = z.strictObject({
  labels: z
    .strictObject({
      implement: label("agent:implement"),
      review: label("agent:review"),
      inProgress: label("agent:in-progress"),
      blocked: label("agent:blocked"),
    })
    .prefault({}),
  checkCommand: z.string().min(1).optional(),
  model: z
    .strictObject({
      name: z.string().min(1).default("opus"),
      access: z.enum(["oauth-token", "api-key"]).default("oauth-token"),
    })
    .prefault({}),
  protectedPaths: z
    .array(z.string().min(1))
    .readonly()
    .default(DEFAULT_PROTECTED_PATHS),
});

export type Config = {
  labels: {
    implement: string;
    review: string;
    inProgress: string;
    blocked: string;
  };
  /** The consumer's checks, run before a run pushes commits. */
  checkCommand: string | undefined;
  model: { name: string; access: "oauth-token" | "api-key" };
  /** Globs of the paths no run may change. */
  protectedPaths: readonly string[];
};

/** The config file's name, looked up in the directory the CLI runs in. */
export const DEFAULT_CONFIG_PATH = "software-factory.json";

/** Reads and parses the config file at `file`. A missing file fails. */
export const readConfig = async (file: string): Promise<Config> => {
  const text = await readFile(file, "utf8").catch((error: unknown) => {
    throw new Error(
      `No config file at ${file}. Create it; {} uses every default.`,
      { cause: error }
    );
  });
  return parseConfig(text, file);
};

/** Parses the config file's text; `source` names the file in errors. */
export const parseConfig = (text: string, source: string): Config => {
  const parsed = configSchema.safeParse(parseJson(text, source));
  if (!parsed.success) {
    throw new Error(
      `${source} is invalid. Fix these fields:\n${z.prettifyError(parsed.error)}`
    );
  }
  return { ...parsed.data, checkCommand: parsed.data.checkCommand };
};

const parseJson = (text: string, source: string): unknown => {
  try {
    return JSON.parse(text);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`${source} is not valid JSON: ${reason}`, {
      cause: error,
    });
  }
};
