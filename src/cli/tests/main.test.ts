import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WORKFLOW_ENV } from "./harness.js";

// The entry starts a real run from the process's argv and env. The event
// carries a label no task listens to, so the run skips before it calls
// GitHub or a model.

const argv = process.argv;

afterEach(() => {
  process.argv = argv;
  process.exitCode = undefined;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("main", () => {
  it("runs the command in the process's argv with the real adapters", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "factory-main-"));
    const config = path.join(dir, "config.json");
    const event = path.join(dir, "event.json");
    await writeFile(config, JSON.stringify({ checkCommand: "true" }));
    await writeFile(
      event,
      JSON.stringify({
        action: "labeled",
        label: { name: "wontfix" },
        pull_request: { number: 12 },
        sender: { login: "bob", id: 2 },
      })
    );
    for (const [name, value] of Object.entries(WORKFLOW_ENV)) {
      vi.stubEnv(name, value);
    }
    vi.stubEnv("GITHUB_EVENT_NAME", "pull_request");
    vi.stubEnv("GITHUB_EVENT_PATH", event);
    process.argv = ["node", "main.ts", "run", "review", "--config", config];
    const lines: string[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation((line) => {
      lines.push(String(line));
      return true;
    });

    await import("../main.js");

    expect(process.exitCode).toBe(0);
    expect(lines.map((line) => JSON.parse(line))).toEqual([
      {
        time: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
        level: "info",
        event: "cli.done",
        task: "review",
        outcome: { status: "skipped" },
      },
    ]);
  });
});
