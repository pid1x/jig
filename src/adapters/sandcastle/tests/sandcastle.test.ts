// Sandcastle itself is a third-party library and is replaced here; these
// tests pin what the adapter adds on top: the request it builds and how it
// maps Sandcastle's result and its structured-output error.

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentRequest, LogEntry } from "../../../core/ports.js";
import { createSandcastleAgent } from "../index.js";

const sandcastle = vi.hoisted(() => {
  class StructuredOutputError extends Error {
    constructor(readonly commits: { sha: string }[]) {
      super("no output tag");
    }
  }
  type RunOptions = {
    logging: { onAgentStreamEvent: (event: unknown) => void };
  };
  type RunResult = { output: string; commits: { sha: string }[] };
  return {
    run: vi.fn<(options: RunOptions) => Promise<RunResult>>(),
    claudeCode: vi.fn<(model: string, options: unknown) => unknown>(
      (model: string, options: unknown) => ({
        model,
        options,
      })
    ),
    StructuredOutputError,
  };
});

vi.mock("@ai-hero/sandcastle", () => ({
  run: sandcastle.run,
  claudeCode: sandcastle.claudeCode,
  Output: { string: (options: unknown) => ({ string: options }) },
  StructuredOutputError: sandcastle.StructuredOutputError,
}));
vi.mock("@ai-hero/sandcastle/sandboxes/no-sandbox", () => ({
  noSandbox: () => "no-sandbox",
}));

const request: AgentRequest = {
  workdir: "/work/widgets",
  prompt: "Review PR #12",
  outputTag: "factory-output",
  model: "claude-test",
  credentials: { name: "MODEL_TOKEN", value: "test-model-token" },
};

const agentLoggingTo = (entries: LogEntry[] = []) =>
  createSandcastleAgent({ logger: { log: (entry) => entries.push(entry) } });

beforeEach(() => {
  sandcastle.run.mockReset();
  sandcastle.claudeCode.mockClear();
});

describe("Sandcastle agent", () => {
  it("returns the raw output and the commit SHAs", async () => {
    sandcastle.run.mockResolvedValue({
      output: '{"verdict":"approve"}',
      commits: [{ sha: "abc123" }, { sha: "def456" }],
    });

    expect(await agentLoggingTo().run(request)).toEqual({
      rawOutput: '{"verdict":"approve"}',
      commits: ["abc123", "def456"],
    });
  });

  it("runs in the workdir with the prompt and the output tag", async () => {
    sandcastle.run.mockResolvedValue({ output: "", commits: [] });

    await agentLoggingTo().run(request);

    expect(sandcastle.run).toHaveBeenCalledWith(
      expect.objectContaining({
        cwd: "/work/widgets",
        prompt: "Review PR #12",
        output: { string: { tag: "factory-output", maxRetries: 1 } },
      })
    );
  });

  it("commits on the checked-out head and logs to a file of its own", async () => {
    sandcastle.run.mockResolvedValue({ output: "", commits: [] });

    await agentLoggingTo().run(request);

    expect(sandcastle.run).toHaveBeenCalledWith(
      expect.objectContaining({
        sandbox: "no-sandbox",
        branchStrategy: { type: "head" },
        logging: expect.objectContaining({
          type: "file",
          path: expect.stringMatching(/\/factory-agent-[^/]+\/agent\.log$/),
        }),
      })
    );
  });

  it("lets Claude Code act without asking and without crediting itself", async () => {
    sandcastle.run.mockResolvedValue({ output: "", commits: [] });

    await agentLoggingTo().run(request);

    expect(sandcastle.claudeCode).toHaveBeenCalledWith(
      "claude-test",
      expect.objectContaining({
        permissionMode: "bypassPermissions",
        config: expect.objectContaining({ includeCoAuthoredBy: false }),
      })
    );
  });

  it("passes only the model credentials and denies pushing by default", async () => {
    sandcastle.run.mockResolvedValue({ output: "", commits: [] });

    await agentLoggingTo().run(request);

    expect(sandcastle.claudeCode).toHaveBeenCalledWith(
      "claude-test",
      expect.objectContaining({
        env: { MODEL_TOKEN: "test-model-token" },
        config: expect.objectContaining({
          permissions: {
            deny: ["Bash(git push:*)", "Bash(gh:*)", "Bash(curl:*)"],
          },
        }),
      })
    );
  });

  it("returns no output, but the commits, when the agent wrote no output tag", async () => {
    sandcastle.run.mockRejectedValue(
      new sandcastle.StructuredOutputError([{ sha: "abc123" }])
    );

    expect(await agentLoggingTo().run(request)).toEqual({
      rawOutput: undefined,
      commits: ["abc123"],
    });
  });

  it("rethrows any other failure", async () => {
    sandcastle.run.mockRejectedValue(new Error("claude not found"));

    await expect(agentLoggingTo().run(request)).rejects.toThrow(
      "claude not found"
    );
  });

  it("logs each agent stream event", async () => {
    sandcastle.run.mockImplementation(async (options) => {
      options.logging.onAgentStreamEvent({ type: "text", text: "Looking" });
      return { output: "", commits: [] };
    });
    const entries: LogEntry[] = [];

    await agentLoggingTo(entries).run(request);

    expect(entries).toEqual([
      {
        level: "info",
        event: "agent.stream",
        agentEvent: { type: "text", text: "Looking" },
      },
    ]);
  });
});
