// Runs implement once through the core run entry: a fake GitHub holding
// ticket #21, and a fake agent that records its prompt and answers with a PR.

import { createFakeAgent } from "../../../core/fakes/fake-agent.js";
import {
  createFakeGitHub,
  type FakeGitHubSeed,
  type FakeTicket,
} from "../../../core/fakes/fake-github.js";
import { runTask } from "../../../core/run.js";
import { implementTask, type ImplementOptions } from "../index.js";

export const WELL_FORMED = `## What to build

A widget counter.

## Acceptance criteria

- [ ] count() returns the number of widgets

## Blocked by

None`;

type Setup = {
  ticket?: Partial<FakeTicket>;
  world?: FakeGitHubSeed;
  options?: ImplementOptions;
};

const SETTINGS = {
  workdir: "/tmp/work",
  model: "a-model",
  credentials: { name: "MODEL_TOKEN", value: "secret" },
  labels: { inProgress: "agent:in-progress", blocked: "agent:blocked" },
  runUrl: undefined,
  runId: "1001-1",
  commitAuthor: { name: "factory[bot]", email: "bot@example.com" },
};

const seed = (ticket: Partial<FakeTicket>, world: FakeGitHubSeed) =>
  createFakeGitHub({
    ...world,
    tickets: [
      {
        number: 21,
        title: "Count widgets",
        body: WELL_FORMED,
        author: "alice",
        authorAssociation: "MEMBER",
        labels: ["agent:implement"],
        ...ticket,
      },
      ...(world.tickets ?? []),
    ],
  });

export const runImplement = async ({
  ticket = {},
  world = {},
  options,
}: Setup = {}) => {
  const github = seed(ticket, world);
  const prompts: string[] = [];
  const outcome = await runTask(implementTask(options), {
    event: {
      kind: "label-added",
      subject: { kind: "ticket", number: 21 },
      label: "agent:implement",
      sender: { login: "alice", id: 101 },
    },
    ports: {
      gitHost: github.gitHost,
      ticketTracker: github.ticketTracker,
      checks: { run: async () => ({ passed: true, output: "" }) },
      agent: createFakeAgent({
        rawOutput: JSON.stringify({
          commits: [{ sha: "c1", message: "Count widgets" }],
          title: "Count widgets",
          summary: "Adds count().",
        }),
        commits: ["c1"],
        respond: (request) => {
          prompts.push(request.prompt);
          return {};
        },
      }),
      logger: { log: () => {} },
    },
    settings: SETTINGS,
  });
  return { github, prompts, outcome };
};
