// Starts the CLI in a temporary directory with a fake GitHub and agent, and
// records what it built and logged.

import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  createFakeAgent,
  type FakeAgentScript,
} from "../../core/fakes/fake-agent.js";
import {
  createFakeGitHub,
  type FakeGitHubSeed,
} from "../../core/fakes/fake-github.js";
import type { AgentRequest, LogEntry } from "../../core/ports.js";
import { runCli } from "../cli.js";

export const NOW = new Date("2026-12-05T10:00:00Z");

/** The env the workflow sets, minus the event path the harness fills in. */
export const WORKFLOW_ENV = {
  FACTORY_GITHUB_TOKEN: "app-token",
  GITHUB_TOKEN: "actions-token",
  GH_TOKEN: "gh-token",
  GITHUB_REPOSITORY: "acme/widgets",
  CLAUDE_CODE_OAUTH_TOKEN: "oauth-secret",
  ANTHROPIC_API_KEY: "api-secret",
  HOME: "/home/runner",
};

export type CliRun = {
  argv: string[];
  /** Written to software-factory.json in the CLI's directory; none if undefined. */
  config?: unknown;
  env?: Record<string, string>;
  eventName: string;
  event: unknown;
  seed?: FakeGitHubSeed;
  agent?: FakeAgentScript;
};

export const startCli = async (run: CliRun) => {
  const cwd = await mkdtemp(path.join(tmpdir(), "factory-cli-"));
  if (run.config !== undefined) {
    await writeFile(
      path.join(cwd, "software-factory.json"),
      JSON.stringify(run.config)
    );
  }
  const eventPath = path.join(cwd, "event.json");
  await writeFile(eventPath, JSON.stringify(run.event));
  const env: Record<string, string | undefined> = {
    ...WORKFLOW_ENV,
    GITHUB_EVENT_NAME: run.eventName,
    GITHUB_EVENT_PATH: eventPath,
    ...run.env,
  };
  const github = createFakeGitHub(run.seed);
  const lines: string[] = [];
  const requests: AgentRequest[] = [];
  const built = { github: [] as unknown[], checks: [] as string[] };
  const agent = createFakeAgent(run.agent);
  const code = await runCli({
    argv: run.argv,
    env,
    cwd,
    write: (line) => lines.push(line),
    now: () => NOW,
    adapters: {
      createGitHub: (options) => {
        built.github.push(options);
        return github;
      },
      createAgent: ({ logger }) => ({
        run: async (request) => {
          requests.push(request);
          logger.log({ level: "info", event: "agent.ran" });
          return agent.run(request);
        },
      }),
      createChecks: ({ command }) => {
        built.checks.push(command);
        return { run: async () => ({ passed: true, output: "" }) };
      },
    },
  });
  const logs = lines.map((line): LogEntry => JSON.parse(line));
  return { code, cwd, env, github, logs, requests, built, lines };
};

export const BODY = `## What to build

A widget counter.

## Acceptance criteria

- [ ] count() returns the number of widgets

## Blocked by

None`;
