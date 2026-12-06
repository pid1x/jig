import path from "node:path";
import { describe, expect, it } from "vitest";
import { startCli, type CliRun } from "./harness.js";

const PULL_REQUEST = {
  number: 12,
  title: "Count widgets",
  body: "",
  author: "bob",
  authorAssociation: "MEMBER" as const,
  headRef: "count-widgets",
  headSha: "def456",
  baseRef: "main",
  isFork: false,
  closesTickets: [],
  labels: ["bot:review"],
  diff: "diff --git a/count.ts b/count.ts\n+export const count = 2;\n",
};

const PASS = JSON.stringify({ verdict: "pass", reasons: ["Fine."] });

const review = (run: Partial<CliRun> = {}) =>
  startCli({
    argv: ["run", "review", "--workdir", "checkout"],
    config: {
      labels: { review: "bot:review", inProgress: "bot:busy" },
      model: { name: "a-model" },
    },
    eventName: "pull_request_target",
    event: {
      action: "labeled",
      label: { name: "bot:review" },
      pull_request: { number: 12 },
      sender: { login: "bob", id: 2 },
    },
    seed: { pullRequests: [PULL_REQUEST] },
    agent: { rawOutput: PASS },
    ...run,
  });

const USAGE =
  "Usage: run <task> --workdir <checkout> [--config <file>]. Tasks: review, implement";

describe("the CLI running review", () => {
  it("reviews the labelled PR with the config's labels and model", async () => {
    const { code, cwd, github, requests, built } = await review();

    expect(code).toBe(0);
    expect(built.github).toEqual([
      { token: "app-token", owner: "acme", repo: "widgets" },
    ]);
    expect(requests).toMatchObject([
      {
        workdir: path.join(cwd, "checkout"),
        model: "a-model",
        credentials: { name: "CLAUDE_CODE_OAUTH_TOKEN", value: "oauth-secret" },
      },
    ]);
    expect(github.timelineOf(12)).toEqual([
      { kind: "label-removed", label: "bot:review" },
      { kind: "label-added", label: "bot:busy" },
      { kind: "comment", body: "**Review verdict: pass**\n\n- Fine." },
      { kind: "label-removed", label: "bot:busy" },
    ]);
  });

  it("logs the agent's events and the outcome as JSON lines", async () => {
    const { lines } = await review();

    expect(lines).toEqual([
      expect.stringContaining('"event":"run.started"'),
      '{"time":"2026-12-05T10:00:00.000Z","level":"info","event":"agent.ran"}\n',
      expect.stringContaining('"event":"run.finished"'),
      '{"time":"2026-12-05T10:00:00.000Z","level":"info","event":"cli.done","task":"review","outcome":{"status":"finished"}}\n',
    ]);
  });

  it("removes every secret from the env and keeps the rest", async () => {
    const { env } = await review();

    expect(Object.keys(env).sort()).toEqual([
      "GITHUB_EVENT_NAME",
      "GITHUB_EVENT_PATH",
      "GITHUB_REPOSITORY",
      "HOME",
    ]);
  });

  it("works in the directory it runs in without --workdir", async () => {
    const { cwd, requests } = await review({ argv: ["run", "review"] });

    expect(requests[0]?.workdir).toBe(cwd);
  });

  it("goes red when the run ends blocked, linking the CI run", async () => {
    const { code, github, logs } = await review({
      config: { labels: { review: "bot:review", blocked: "bot:stuck" } },
      env: { GITHUB_SERVER_URL: "https://github.com", GITHUB_RUN_ID: "99" },
      agent: { rawOutput: "no verdict" },
    });

    expect(code).toBe(1);
    expect(github.labelsOf(12)).toEqual(["bot:stuck"]);
    expect(github.commentsOn(12).join()).toContain(
      "https://github.com/acme/widgets/actions/runs/99"
    );
    expect(logs.at(-1)).toMatchObject({
      event: "cli.done",
      outcome: { status: "blocked" },
    });
  });

  it("skips a PR labelled with another label, staying green", async () => {
    const { code, requests } = await review({ config: {} });

    expect(code).toBe(0);
    expect(requests).toEqual([]);
  });

  it("reads the config file --config names, relative to its directory", async () => {
    const { code, logs } = await review({
      argv: ["run", "review", "--config", "other.json"],
    });

    expect(code).toBe(1);
    expect(logs.at(-1)?.error).toMatch(
      /^No config file at \/.*\/other\.json\./
    );
  });
});

describe("the CLI failing before a run", () => {
  it.each([
    [[]],
    [["run"]],
    [["run", "deploy"]],
    [["run", "toString"]],
    [["start", "review"]],
  ])("prints the usage for %j", async (argv) => {
    const { code, logs } = await review({ argv });

    expect(code).toBe(1);
    expect(logs).toEqual([
      {
        time: "2026-12-05T10:00:00.000Z",
        level: "error",
        event: "run.failed",
        error: USAGE,
      },
    ]);
  });

  it("names the config file it looked for in its directory", async () => {
    const { cwd, logs } = await review({ config: undefined });

    expect(logs.at(-1)?.error).toBe(
      `No config file at ${path.join(cwd, "software-factory.json")}. Create it; {} uses every default.`
    );
  });
});
