// The agent port on top of @ai-hero/sandcastle, running Claude Code directly
// on the runner (no container). Kept thin so it can be replaced: core parses
// the structured output itself, so this adapter returns the raw tag contents.
// Its tests replace Sandcastle, a third-party library, and pin only the
// mapping this adapter adds.

import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  claudeCode,
  Output,
  run,
  StructuredOutputError,
} from "@ai-hero/sandcastle";
import { noSandbox } from "@ai-hero/sandcastle/sandboxes/no-sandbox";
import type { Agent, Logger } from "../../core/ports.js";

export type SandcastleAgentOptions = {
  logger: Logger;
  /** Shell commands the agent may never run, e.g. pushing or calling GitHub. */
  deniedCommands?: string[];
};

const DEFAULT_DENIED = ["Bash(git push:*)", "Bash(gh:*)", "Bash(curl:*)"];

export const createSandcastleAgent = ({
  logger,
  deniedCommands = DEFAULT_DENIED,
}: SandcastleAgentOptions): Agent => ({
  async run(request) {
    const logDir = await mkdtemp(path.join(tmpdir(), "factory-agent-"));
    try {
      const result = await run({
        agent: claudeCode(request.model, {
          // Passed explicitly: the runner's env must not hold other secrets.
          env: { [request.credentials.name]: request.credentials.value },
          permissionMode: "bypassPermissions",
          config: {
            includeCoAuthoredBy: false,
            permissions: { deny: deniedCommands },
          },
        }),
        sandbox: noSandbox(),
        cwd: request.workdir,
        prompt: request.prompt,
        branchStrategy: { type: "head" },
        output: Output.string({ tag: request.outputTag, maxRetries: 1 }),
        logging: {
          type: "file",
          path: path.join(logDir, "agent.log"),
          onAgentStreamEvent: (agentEvent) =>
            logger.log({ level: "info", event: "agent.stream", agentEvent }),
        },
      });
      return {
        rawOutput: result.output,
        commits: result.commits.map((commit) => commit.sha),
      };
    } catch (error) {
      if (error instanceof StructuredOutputError) {
        return {
          rawOutput: undefined,
          commits: error.commits.map((commit) => commit.sha),
        };
      }
      throw error;
    }
  },
});
