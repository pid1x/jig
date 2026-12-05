// The composition root: wires the adapters into a preset and starts one run.
// The process, its env and the adapters come in from main.ts, so a test can
// start the CLI with fakes.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { errorMessage } from "../core/blocked.js";
import type {
  Agent,
  CheckRunner,
  GitHost,
  Logger,
  TicketTracker,
} from "../core/ports.js";
import { runTask, type RunInput, type RunSettings } from "../core/run.js";
import { implementTask } from "../presets/implement/index.js";
import { reviewTask } from "../presets/review/index.js";
import { DEFAULT_CONFIG_PATH, readConfig } from "./config.js";
import { parseTriggerEvent } from "./event.js";
import { createJsonLineLogger } from "./logger.js";
import { readSettings, SECRET_ENV_NAMES, type Settings } from "./settings.js";

/** Builds the ports a run talks through; main.ts passes the real adapters. */
export type CliAdapters = {
  createGitHub: (options: { token: string; owner: string; repo: string }) => {
    gitHost: GitHost;
    ticketTracker: TicketTracker;
  };
  createAgent: (options: { logger: Logger }) => Agent;
  createChecks: (options: { command: string }) => CheckRunner;
};

export type CliOptions = {
  /** The arguments after the script's path. */
  argv: string[];
  /** The process env. The CLI deletes the secrets from it. */
  env: Record<string, string | undefined>;
  /** Directory relative paths resolve against. */
  cwd: string;
  write: (line: string) => void;
  now: () => Date;
  adapters: CliAdapters;
};

// Each task's output type differs, so each entry starts its own run.
const TASKS = {
  review: (settings: Settings, input: RunInput) =>
    runTask(reviewTask({ triggerLabel: settings.labels.review }), input),
  implement: (settings: Settings, input: RunInput) =>
    runTask(
      implementTask({
        triggerLabel: settings.labels.implement,
        reviewLabel: settings.labels.review,
      }),
      input
    ),
};

type TaskName = keyof typeof TASKS;

const TASK_NAMES = Object.keys(TASKS);

const isTaskName = (name: string | undefined): name is TaskName =>
  TASK_NAMES.some((task) => task === name);

const parseCommand = ({ argv, cwd }: Pick<CliOptions, "argv" | "cwd">) => {
  const { positionals, values } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { workdir: { type: "string" }, config: { type: "string" } },
  });
  const [command, taskName] = positionals;
  if (command !== "run" || !isTaskName(taskName)) {
    throw new Error(
      `Usage: run <task> --workdir <checkout> [--config <file>]. Tasks: ${TASK_NAMES.join(", ")}`
    );
  }
  return {
    taskName,
    workdir: values.workdir ? path.resolve(cwd, values.workdir) : cwd,
    configPath: path.resolve(cwd, values.config ?? DEFAULT_CONFIG_PATH),
  };
};

const toRunSettings = (
  settings: Settings,
  { workdir, now }: { workdir: string; now: () => Date }
): RunSettings => ({
  workdir,
  model: settings.model,
  credentials: settings.credentials,
  labels: {
    inProgress: settings.labels.inProgress,
    blocked: settings.labels.blocked,
  },
  runUrl: settings.runUrl,
  // Outside CI the clock keeps the branches of local runs apart.
  runId: settings.runId ?? `local-${now().getTime()}`,
  commitAuthor: settings.commitAuthor,
  protectedPaths: settings.protectedPaths,
  botLogin: settings.botLogin,
});

const readEvent = async (settings: Settings) => {
  const payload: unknown = JSON.parse(
    // Stryker disable next-line StringLiteral: JSON.parse decodes a Buffer as UTF-8 too, so no encoding changes the result
    await readFile(settings.eventPath, "utf8")
  );
  return parseTriggerEvent(settings.eventName, payload);
};

const runCommand = async (options: CliOptions, logger: Logger) => {
  const { env, now, adapters } = options;
  const { taskName, workdir, configPath } = parseCommand(options);
  const settings = readSettings(env, await readConfig(configPath));
  // The agent inherits this process's env; it must hold no tokens. The
  // model token reaches the agent explicitly through the agent port.
  for (const name of SECRET_ENV_NAMES) delete env[name];

  const event = await readEvent(settings);
  const github = adapters.createGitHub({
    token: settings.githubToken,
    owner: settings.owner,
    repo: settings.repo,
  });
  const outcome = await TASKS[taskName](settings, {
    event,
    ports: {
      gitHost: github.gitHost,
      ticketTracker: github.ticketTracker,
      agent: adapters.createAgent({ logger }),
      checks: settings.checkCommand
        ? adapters.createChecks({ command: settings.checkCommand })
        : undefined,
      logger,
    },
    settings: toRunSettings(settings, { workdir, now }),
  });
  logger.log({ level: "info", event: "cli.done", task: taskName, outcome });
  // A blocked run has explained itself on GitHub; the CI run still goes red.
  return outcome.status === "blocked" ? 1 : 0;
};

/** Runs one CLI command and resolves to the process's exit code. */
export const runCli = async (options: CliOptions): Promise<number> => {
  const logger = createJsonLineLogger(options);
  try {
    return await runCommand(options, logger);
  } catch (error) {
    logger.log({
      level: "error",
      event: "run.failed",
      error: errorMessage(error),
    });
    return 1;
  }
};
