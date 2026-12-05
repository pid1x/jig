// The consumer's config file: labels, checks and model access. Parsed once,
// here. Secrets never go in it; they stay in the environment.

import { readFile } from "node:fs/promises";
import { z } from "zod";
import { errorMessage } from "../core/blocked.js";
import { DEFAULT_PROTECTED_PATHS } from "../core/gates.js";
import { DEFAULT_RUN_LABELS } from "../core/run.js";
import { DEFAULT_IMPLEMENT_OPTIONS } from "../presets/implement/index.js";
import { DEFAULT_REVIEW_OPTIONS } from "../presets/review/index.js";

const label = (fallback: string) => z.string().min(1).default(fallback);

const configSchema = z.strictObject({
  labels: z
    .strictObject({
      implement: label(DEFAULT_IMPLEMENT_OPTIONS.triggerLabel),
      review: label(DEFAULT_REVIEW_OPTIONS.triggerLabel),
      inProgress: label(DEFAULT_RUN_LABELS.inProgress),
      blocked: label(DEFAULT_RUN_LABELS.blocked),
    })
    .prefault({}),
  /** The consumer's checks, run before a run pushes commits. */
  checkCommand: z.string().min(1).optional(),
  model: z
    .strictObject({
      name: z.string().min(1).default("opus"),
      access: z.enum(["oauth-token", "api-key"]).default("oauth-token"),
    })
    .prefault({}),
  /** Globs of the paths no run may change. */
  protectedPaths: z
    .array(z.string().min(1))
    .readonly()
    .default(DEFAULT_PROTECTED_PATHS),
});

export type Config = z.infer<typeof configSchema>;

/** The config file's name, looked up in the directory the CLI runs in. */
export const DEFAULT_CONFIG_PATH = "software-factory.json";

/** Reads and parses the config file at `file`. A missing file fails. */
export const readConfig = async (file: string): Promise<Config> => {
  // Stryker disable next-line StringLiteral: JSON.parse decodes a Buffer as UTF-8 too, so no encoding changes the result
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
  return parsed.data;
};

const parseJson = (text: string, source: string): unknown => {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${source} is not valid JSON: ${errorMessage(error)}`, {
      cause: error,
    });
  }
};
