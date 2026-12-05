// The composition root: wires the GitHub and Sandcastle adapters into a
// preset and starts one run.
// Usage: tsx src/cli/main.ts run <task> --workdir <checkout> [--config <file>]

import { readFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { createCommandCheckRunner } from "../adapters/checks/index.js";
import { createGitHubAdapter } from "../adapters/github/index.js";
import { createSandcastleAgent } from "../adapters/sandcastle/index.js";
import { errorMessage } from "../core/blocked.js";
import type { Logger } from "../core/ports.js";
import { runTask, type RunInput, type RunSettings } from "../core/run.js";
import { implementTask } from "../presets/implement/index.js";
import { reviewTask } from "../presets/review/index.js";
import { DEFAULT_CONFIG_PATH, readConfig } from "./config.js";
import { parseTriggerEvent } from "./event.js";
import { createJsonLineLogger } from "./logger.js";
import { readSettings, SECRET_ENV_NAMES, type Settings } from "./settings.js";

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

const isTaskName = (name: string): name is keyof typeof TASKS => name in TASKS;

const parseCommand = () => {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      workdir: { type: "string", default: "." },
      config: { type: "string", default: DEFAULT_CONFIG_PATH },
    },
  });
  const [command, taskName = ""] = positionals;
  if (command !== "run" || !isTaskName(taskName)) {
    throw new Error(
      `Usage: run <task> --workdir <checkout> [--config <file>]. Tasks: ${Object.keys(TASKS).join(", ")}`
    );
  }
  return {
    taskName,
    workdir: path.resolve(values.workdir),
    configPath: path.resolve(values.config),
  };
};

type Clock = () => Date;

const toRunSettings = (
  settings: Settings,
  { workdir, now }: { workdir: string; now: Clock }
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

const runCommand = async ({ logger, now }: { logger: Logger; now: Clock }) => {
  const { taskName, workdir, configPath } = parseCommand();
  const settings = readSettings(process.env, await readConfig(configPath));
  // The agent inherits this process's env; it must hold no tokens. The
  // model token reaches the agent explicitly through the agent port.
  for (const name of SECRET_ENV_NAMES) delete process.env[name];

  const payload: unknown = JSON.parse(
    await readFile(settings.eventPath, "utf8")
  );
  const event = parseTriggerEvent(settings.eventName, payload);
  const github = createGitHubAdapter({
    token: settings.githubToken,
    owner: settings.owner,
    repo: settings.repo,
  });

  const outcome = await TASKS[taskName](settings, {
    event,
    ports: {
      gitHost: github.gitHost,
      ticketTracker: github.ticketTracker,
      agent: createSandcastleAgent({ logger }),
      checks: settings.checkCommand
        ? createCommandCheckRunner({ command: settings.checkCommand })
        : undefined,
      logger,
    },
    settings: toRunSettings(settings, { workdir, now }),
  });
  logger.log({ level: "info", event: "cli.done", task: taskName, outcome });
  // A blocked run has explained itself on GitHub; the CI run still goes red.
  if (outcome.status === "blocked") process.exitCode = 1;
};

const main = async () => {
  const now: Clock = () => new Date();
  const logger = createJsonLineLogger({
    write: (line) => process.stdout.write(line),
    now,
  });
  try {
    await runCommand({ logger, now });
  } catch (error) {
    logger.log({
      level: "error",
      event: "run.failed",
      error: errorMessage(error),
    });
    process.exitCode = 1;
  }
};

await main();
