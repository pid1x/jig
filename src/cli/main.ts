// The composition root: wires the GitHub and Sandcastle adapters into a
// preset and starts one run.
// Usage: tsx src/cli/main.ts run <task> --workdir <checkout>

import { readFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { createGitCheckout } from "../adapters/git/index.js";
import { createGitHubAdapter } from "../adapters/github/index.js";
import { createSandcastleAgent } from "../adapters/sandcastle/index.js";
import { runTask, type RunInput } from "../core/run.js";
import { implementTask } from "../presets/implement/index.js";
import { reviewTask } from "../presets/review/index.js";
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

const main = async () => {
  const logger = createJsonLineLogger({
    write: (line) => process.stdout.write(line),
    now: () => new Date(),
  });
  try {
    const { positionals, values } = parseArgs({
      allowPositionals: true,
      options: { workdir: { type: "string", default: "." } },
    });
    const [command, taskName = ""] = positionals;
    if (command !== "run" || !isTaskName(taskName)) {
      throw new Error(
        `Usage: run <task> --workdir <checkout>. Tasks: ${Object.keys(TASKS).join(", ")}`
      );
    }

    const settings = readSettings(process.env);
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

    const workdir = path.resolve(values.workdir);

    const outcome = await TASKS[taskName](settings, {
      event,
      ports: {
        gitHost: github.gitHost,
        ticketTracker: github.ticketTracker,
        checkout: createGitCheckout({
          workdir,
          checkCommand: settings.checkCommand,
          remoteUrl: settings.remoteUrl,
          token: settings.githubToken,
        }),
        agent: createSandcastleAgent({ logger }),
        logger,
      },
      settings: {
        workdir,
        model: settings.model,
        credentials: settings.credentials,
        labels: {
          inProgress: settings.labels.inProgress,
          blocked: settings.labels.blocked,
        },
        runUrl: settings.runUrl,
        // Outside CI the clock keeps the branches of local runs apart.
        runId: settings.runId ?? `local-${Date.now()}`,
      },
    });
    logger.log({ level: "info", event: "cli.done", task: taskName, outcome });
    // A blocked run has explained itself on GitHub; the CI run still goes red.
    if (outcome.status === "blocked") process.exitCode = 1;
  } catch (error) {
    logger.log({
      level: "error",
      event: "run.failed",
      error: error instanceof Error ? error.message : String(error),
    });
    process.exitCode = 1;
  }
};

await main();
