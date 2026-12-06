import { describe, expect, it } from "vitest";
import { parseConfig } from "./config.js";
import { parseTriggerEvent } from "./event.js";
import { createJsonLineLogger } from "./logger.js";
import { readSettings } from "./settings.js";

const env = {
  FACTORY_GITHUB_TOKEN: "app-token",
  GITHUB_REPOSITORY: "acme/widgets",
  GITHUB_EVENT_NAME: "pull_request_target",
  GITHUB_EVENT_PATH: "/tmp/event.json",
  CLAUDE_CODE_OAUTH_TOKEN: "oauth-secret",
  ANTHROPIC_API_KEY: "api-secret",
};

const defaults = parseConfig("{}", "software-factory.json");

describe("readSettings", () => {
  it("joins the config with the secrets and CI values from the environment", () => {
    const config = parseConfig(
      JSON.stringify({
        labels: { review: "bot:review" },
        checkCommand: "make test",
        model: { name: "a-model" },
        protectedPaths: ["Makefile"],
      }),
      "software-factory.json"
    );

    expect(readSettings(env, config)).toEqual({
      githubToken: "app-token",
      owner: "acme",
      repo: "widgets",
      eventName: "pull_request_target",
      eventPath: "/tmp/event.json",
      model: "a-model",
      credentials: { name: "CLAUDE_CODE_OAUTH_TOKEN", value: "oauth-secret" },
      labels: {
        inProgress: "agent:in-progress",
        review: "bot:review",
        implement: "agent:implement",
        blocked: "agent:blocked",
      },
      runUrl: undefined,
      runId: undefined,
      checkCommand: "make test",
      commitAuthor: undefined,
      protectedPaths: ["Makefile"],
      botLogin: undefined,
    });
  });

  it("takes the factory's git identity from the environment", () => {
    const settings = readSettings(
      {
        ...env,
        FACTORY_GIT_AUTHOR_NAME: "factory[bot]",
        FACTORY_GIT_AUTHOR_EMAIL: "9+factory[bot]@users.noreply.github.com",
      },
      defaults
    );

    expect(settings.commitAuthor).toEqual({
      name: "factory[bot]",
      email: "9+factory[bot]@users.noreply.github.com",
    });
  });

  it("takes the factory bot's login from the environment", () => {
    const settings = readSettings(
      { ...env, FACTORY_BOT_LOGIN: "factory[bot]" },
      defaults
    );

    expect(settings.botLogin).toBe("factory[bot]");
  });

  it("refuses half a git identity", () => {
    expect(() =>
      readSettings(
        { ...env, FACTORY_GIT_AUTHOR_NAME: "factory[bot]" },
        defaults
      )
    ).toThrow(/FACTORY_GIT_AUTHOR_EMAIL/);
  });

  it("reads an API key when the config sets model access to api-key", () => {
    const config = parseConfig(
      JSON.stringify({ model: { access: "api-key" } }),
      "software-factory.json"
    );

    expect(readSettings(env, config).credentials).toEqual({
      name: "ANTHROPIC_API_KEY",
      value: "api-secret",
    });
  });

  it("ignores the old env settings now that the config holds them", () => {
    const settings = readSettings(
      {
        ...env,
        FACTORY_MODEL: "env-model",
        FACTORY_MODEL_ACCESS: "api-key",
        FACTORY_LABEL_REVIEW: "env:review",
        FACTORY_CHECK_COMMAND: "env check",
      },
      defaults
    );

    expect(settings.model).toBe("opus");
    expect(settings.credentials.name).toBe("CLAUDE_CODE_OAUTH_TOKEN");
    expect(settings.labels.review).toBe("agent:review");
    expect(settings.checkCommand).toBeUndefined();
  });

  it("takes the run link from the environment", () => {
    const settings = readSettings(
      {
        ...env,
        GITHUB_SERVER_URL: "https://github.com",
        GITHUB_RUN_ID: "99",
        GITHUB_RUN_ATTEMPT: "2",
      },
      defaults
    );

    expect(settings.runId).toBe("99-2");
    expect(settings.runUrl).toBe(
      "https://github.com/acme/widgets/actions/runs/99"
    );
  });

  it("fails naming every missing setting", () => {
    expect(() =>
      readSettings({ GITHUB_REPOSITORY: "acme/widgets" }, defaults)
    ).toThrow(/FACTORY_GITHUB_TOKEN[\s\S]*CLAUDE_CODE_OAUTH_TOKEN/);
  });
});

const labelledPayload = {
  action: "labeled",
  label: { name: "agent:review" },
  pull_request: { number: 12 },
  sender: { login: "bob", id: 2 },
};

describe("parseTriggerEvent", () => {
  it("turns a labelled PR into a label-added event", () => {
    expect(parseTriggerEvent("pull_request_target", labelledPayload)).toEqual({
      kind: "label-added",
      subject: { kind: "pull-request", number: 12 },
      label: "agent:review",
      sender: { login: "bob", id: 2 },
    });
  });

  it("refuses events it cannot start a run from", () => {
    expect(() => parseTriggerEvent("push", labelledPayload)).toThrow(
      'Cannot start a run from a "push" event. ' +
        "Wire the task to pull_request or pull_request_target or issues with types: [labeled]."
    );
    expect(() =>
      parseTriggerEvent("pull_request", { ...labelledPayload, label: null })
    ).toThrow(/not labelled/);
  });

  it("turns a labelled issue into a label-added event on a ticket", () => {
    const payload = {
      action: "labeled",
      label: { name: "agent:implement" },
      issue: { number: 21 },
      sender: { login: "alice", id: 101 },
    };

    expect(parseTriggerEvent("issues", payload)).toEqual({
      kind: "label-added",
      subject: { kind: "ticket", number: 21 },
      label: "agent:implement",
      sender: { login: "alice", id: 101 },
    });
  });
});

describe("createJsonLineLogger", () => {
  it("writes one JSON object per line with the time", () => {
    const lines: string[] = [];
    const logger = createJsonLineLogger({
      write: (line) => lines.push(line),
      now: () => new Date("2026-12-05T10:00:00Z"),
    });

    logger.log({ level: "info", event: "run.started", number: 12 });

    expect(lines).toEqual([
      '{"time":"2026-12-05T10:00:00.000Z","level":"info","event":"run.started","number":12}\n',
    ]);
  });
});
