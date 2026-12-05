// The CLI's entry: hands the process and the real adapters to the
// composition root in cli.ts.
// Usage: tsx src/cli/main.ts run <task> --workdir <checkout> [--config <file>]

import { createCommandCheckRunner } from "../adapters/checks/index.js";
import { createGitHubAdapter } from "../adapters/github/index.js";
import { createSandcastleAgent } from "../adapters/sandcastle/index.js";
import { runCli } from "./cli.js";

process.exitCode = await runCli({
  argv: process.argv.slice(2),
  env: process.env,
  cwd: process.cwd(),
  write: (line) => process.stdout.write(line),
  now: () => new Date(),
  adapters: {
    createGitHub: createGitHubAdapter,
    createAgent: createSandcastleAgent,
    createChecks: createCommandCheckRunner,
  },
});
