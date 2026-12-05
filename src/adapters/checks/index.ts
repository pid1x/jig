// The consumer's checks as one shell command (e.g. `npm run check`) run in
// the checkout. Exit code 0 passes. The command is the consumer's config.

import { spawn } from "node:child_process";
import type { CheckRunner } from "../../core/ports.js";

export type CommandCheckRunnerOptions = {
  command: string;
  /** Characters of output to keep, from the end. */
  maxOutput?: number;
};

export const createCommandCheckRunner = ({
  command,
  maxOutput = 4000,
}: CommandCheckRunnerOptions): CheckRunner => ({
  run: (workdir) =>
    new Promise((resolve, reject) => {
      const child = spawn("sh", ["-c", command], { cwd: workdir });
      let output = "";
      const collect = (chunk: Buffer) => {
        output = (output + chunk.toString()).slice(-maxOutput * 2);
      };
      child.stdout.on("data", collect);
      child.stderr.on("data", collect);
      child.on("error", reject);
      child.on("close", (code) =>
        resolve({ passed: code === 0, output: output.trim().slice(-maxOutput) })
      );
    }),
});
