// An agent that returns a scripted answer instead of calling a model.

import type { Agent, AgentResult } from "../ports.js";

export const createFakeAgent = (script: Partial<AgentResult> = {}): Agent => ({
  async run() {
    return { rawOutput: script.rawOutput, commits: script.commits ?? [] };
  },
});
