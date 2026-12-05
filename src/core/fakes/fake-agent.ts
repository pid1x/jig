// An agent that returns a scripted answer instead of calling a model.
// `respond` lets a test answer depending on the request, e.g. pass only when
// the prompt holds what the task must read.

import type { Agent, AgentRequest, AgentResult } from "../ports.js";

export type FakeAgentScript = Partial<AgentResult> & {
  respond?: (request: AgentRequest) => Partial<AgentResult>;
};

export const createFakeAgent = (script: FakeAgentScript = {}): Agent => ({
  async run(request) {
    const answer = { ...script, ...script.respond?.(request) };
    return { rawOutput: answer.rawOutput, commits: answer.commits ?? [] };
  },
});
