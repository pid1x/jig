import { describe, expect, it } from "vitest";
import { createFakeAgent } from "../../../core/fakes/fake-agent.js";
import { createFakeGitHub } from "../../../core/fakes/fake-github.js";
import { runTask } from "../../../core/run.js";
import { implementTask } from "../index.js";

// Implement must not loosen the gates it is judged by: a run whose commits
// touch the pre-commit hook or the checks ends blocked, with nothing pushed.

const BODY = `## What to build

A widget counter.

## Acceptance criteria

- [ ] count() returns the number of widgets

## Blocked by

None`;

const COMMITS = [
  { sha: "c1", message: "Count widgets" },
  { sha: "c2", message: "Relax the checks" },
];

const implementTouching = async (
  paths: Record<string, string[]>,
  protectedPaths?: string[]
) => {
  const github = createFakeGitHub({
    tickets: [
      {
        number: 21,
        title: "Count widgets",
        body: BODY,
        author: "alice",
        authorAssociation: "MEMBER",
        labels: ["agent:implement"],
      },
    ],
    changedPaths: paths,
  });
  const outcome = await runTask(implementTask(), {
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
          commits: COMMITS,
          title: "Count widgets",
          summary: "Adds count().",
        }),
        commits: COMMITS.map((c) => c.sha),
      }),
      logger: { log: () => {} },
    },
    settings: {
      workdir: "/tmp/work",
      model: "a-model",
      credentials: { name: "MODEL_TOKEN", value: "secret" },
      labels: { inProgress: "agent:in-progress", blocked: "agent:blocked" },
      runUrl: undefined,
      runId: "1001-1",
      commitAuthor: { name: "factory[bot]", email: "bot@example.com" },
      protectedPaths,
    },
  });
  return { github, outcome };
};

describe("implement and the gates", () => {
  it("blocks a run whose commits touch the gates, naming the files", async () => {
    const { github, outcome } = await implementTouching({
      c1: ["src/count.ts", "src/count.test.ts"],
      c2: [".husky/pre-commit", ".oxlintrc.json", "src/count.ts"],
    });

    expect(outcome).toMatchObject({ status: "blocked", step: "gates" });
    expect(github.branches()).toEqual([]);
    expect(github.openedPullRequests()).toEqual([]);
    expect(github.labelsOf(21)).toEqual(["agent:blocked"]);
    const [comment, ...more] = github.commentsOn(21);
    expect(more).toEqual([]);
    expect(comment).toContain("`.husky/pre-commit`");
    expect(comment).toContain("`.oxlintrc.json`");
    expect(comment).not.toContain("`src/count.ts`");
  });

  it.each([
    "scripts/check-file-tokens.js",
    "vitest.config.ts",
    "tsconfig.json",
    ".prettierrc",
    "eslint.config.mjs",
    "package.json",
    "package-lock.json",
    "software-factory.json",
  ])("counts %s as a gate", async (path) => {
    const { github, outcome } = await implementTouching({ c2: [path] });

    expect(outcome).toMatchObject({ status: "blocked", step: "gates" });
    expect(github.openedPullRequests()).toEqual([]);
    expect(github.commentsOn(21)[0]).toContain(`\`${path}\``);
  });

  it("judges by the consumer's protected paths when the run is given them", async () => {
    const { github, outcome } = await implementTouching(
      { c1: ["Makefile"], c2: [".husky/pre-commit"] },
      ["Makefile"]
    );

    expect(outcome).toMatchObject({ status: "blocked", step: "gates" });
    const comment = github.commentsOn(21)[0];
    expect(comment).toContain("`Makefile`");
    expect(comment).not.toContain("`.husky/pre-commit`");
  });

  it("opens the PR when no commit touches a gate", async () => {
    const { github, outcome } = await implementTouching({
      c1: ["src/count.ts"],
      c2: ["src/scripts/helper.ts", "docs/husky.md"],
    });

    expect(outcome).toEqual({ status: "finished" });
    expect(github.openedPullRequests()).toHaveLength(1);
  });
});
