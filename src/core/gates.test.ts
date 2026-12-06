import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createFakeAgent } from "./fakes/fake-agent.js";
import { createFakeGitHub } from "./fakes/fake-github.js";
import { runTask, type RunSettings } from "./run.js";
import { defineTask } from "./task.js";

// A run whose commits touch a gate ends blocked before anything is pushed.
// Driven through the core run entry with a made-up task that pushes the
// agent's commits to the PR.
const tidyTask = defineTask({
  name: "tidy",
  trigger: { kind: "label-added", subject: "pull-request", label: "tidy" },
  prompt: () => "Tidy.",
  output: z.object({ commits: z.array(z.string()) }),
  actions: ({ commits }) => [
    {
      kind: "push-commits",
      commits: commits.map((sha) => ({ sha, message: `Tidy ${sha}` })),
    },
  ],
});

type Options = {
  commits: string[];
  changedPaths: Record<string, string[]>;
  protectedPaths?: string[];
};

const run = async ({ commits, changedPaths, protectedPaths }: Options) => {
  const github = createFakeGitHub({
    pullRequests: [
      {
        number: 7,
        title: "Add a widget",
        body: "",
        author: "bob",
        authorAssociation: "MEMBER",
        headRef: "widget",
        headSha: "abc123",
        baseRef: "main",
        isFork: false,
        closesTickets: [],
        labels: ["tidy"],
        diff: "",
      },
    ],
    changedPaths,
  });
  const settings: RunSettings = {
    workdir: "/tmp/checkout",
    model: "a-model",
    credentials: { name: "MODEL_TOKEN", value: "secret" },
    labels: { inProgress: "agent:in-progress", blocked: "agent:blocked" },
    runUrl: undefined,
    runId: "1",
    commitAuthor: { name: "factory[bot]", email: "9+factory[bot]@example.com" },
    protectedPaths,
  };
  const outcome = await runTask(tidyTask, {
    event: {
      kind: "label-added",
      subject: { kind: "pull-request", number: 7 },
      label: "tidy",
      sender: { login: "alice", id: 1 },
    },
    ports: {
      gitHost: github.gitHost,
      ticketTracker: github.ticketTracker,
      agent: createFakeAgent({
        rawOutput: JSON.stringify({ commits }),
        commits,
      }),
      checks: { run: async () => ({ passed: true, output: "" }) },
      logger: { log: () => {} },
    },
    settings,
  });
  const pushed = github.commitsOn("widget").map((commit) => commit.sha);
  return { outcome, pushed, comments: github.commentsOn(7) };
};

describe("a run whose commits touch a gate", () => {
  it.each([
    ".husky/pre-commit",
    ".githooks/pre-commit",
    "scripts/check.js",
    "package.json",
    "package-lock.json",
    "software-factory.json",
    ".oxlintrc.json",
    ".eslintrc.json",
    "eslint.config.js",
    ".prettierrc",
    ".prettierignore",
    "prettier.config.mjs",
    ".lintstagedrc.json",
    "lint-staged.config.js",
    "vitest.config.ts",
    "vitest.workspace.ts",
    "tsconfig.build.json",
    "AGENTS.md",
    "CLAUDE.md",
    "CODING_STANDARDS.md",
    "stryker.config.mjs",
  ])("blocks without pushing when a commit changes %s", async (path) => {
    const { outcome, pushed } = await run({
      commits: ["c1"],
      changedPaths: { c1: ["src/widget.ts", path] },
    });

    expect(outcome).toEqual({
      status: "blocked",
      step: "gates",
      reason:
        "The agent's commits change files the checks depend on, so none " +
        `were pushed: \`${path}\`.`,
    });
    expect(pushed).toEqual(["abc123"]);
  });

  it("names every gate file once, sorted, and says a human must change it", async () => {
    const { outcome, comments } = await run({
      commits: ["c1", "c2"],
      changedPaths: {
        c1: ["scripts/b.js", "package.json"],
        c2: ["scripts/b.js", "scripts/a.js"],
      },
    });

    expect(outcome).toMatchObject({
      reason:
        "The agent's commits change files the checks depend on, so none " +
        "were pushed: `package.json`, `scripts/a.js`, `scripts/b.js`.",
    });
    expect(comments[0]).toContain(
      "**What to do**\n\nThe agent changed the pre-commit hook or the checks"
    );
  });

  it("judges only the run's own commits", async () => {
    const { outcome, pushed } = await run({
      commits: ["c1"],
      changedPaths: { c1: ["src/widget.ts"], old: ["package.json"] },
    });

    expect(outcome).toEqual({ status: "finished" });
    expect(pushed).toEqual(["abc123", "c1"]);
  });

  it("protects the consumer's own paths instead of the defaults", async () => {
    const { outcome } = await run({
      commits: ["c1", "c2"],
      changedPaths: { c1: ["package.json", "docs/adr/0001.md"] },
      protectedPaths: ["docs/**"],
    });

    expect(outcome).toMatchObject({
      step: "gates",
      reason: expect.stringMatching(/pushed: `docs\/adr\/0001\.md`\.$/),
    });
  });
});
