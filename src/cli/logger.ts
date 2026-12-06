// Structured logs: one JSON object per line, so an observability platform can
// be attached later without changing the run.

import type { Logger } from "../core/ports.js";

export type JsonLineLoggerOptions = {
  write: (line: string) => void;
  now: () => Date;
};

export const createJsonLineLogger = ({
  write,
  now,
}: JsonLineLoggerOptions): Logger => ({
  log(entry) {
    write(`${JSON.stringify({ time: now().toISOString(), ...entry })}\n`);
  },
});
