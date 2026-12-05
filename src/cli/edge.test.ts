import { describe, expect, it } from "vitest";
import { parseTriggerEvent } from "./event.js";
import { createJsonLineLogger } from "./logger.js";
import { readSettings } from "./settings.js";

const env = {
  FACTORY_GITHUB_TOKEN: "app-token",
  GITHUB_REPOSITORY: "acme/widgets",
  GITHUB_EVENT_NAME: "pull_request_target",
  GITHUB_EVENT_PATH: "/tmp/event.json",
  FACTORY_MODEL: "a-model",
  CLAUDE_CODE_OAUTH_TOKEN: "oauth-secret",
  ANTHROPIC_API_KEY: "api-secret",
};

describe("readSettings", () => {
  it("reads model access from the subscription token by default", () => {
    expect(readSettings(env)).toEqual({
      githubToken: "app-token",
      owner: "acme",
      repo: "widgets",
      eventName: "pull_request_target",
      eventPath: "/tmp/event.json",
      model: "a-model",
      credentials: { name: "CLAUDE_CODE_OAUTH_TOKEN", value: "oauth-secret" },
      labels: {
        inProgress: "agent:in-progress",
        review: "agent:review",
        implement: "agent:implement",
        blocked: "agent:blocked",
      },
      runUrl: undefined,
      runId: undefined,
      checkCommand: undefined,
      commitAuthor: undefined,
    });
  });

  it("takes the check command and the factory's git identity from the environment", () => {
    const settings = readSettings({
      ...env,
      FACTORY_CHECK_COMMAND: "npm run check",
      FACTORY_GIT_AUTHOR_NAME: "factory[bot]",
      FACTORY_GIT_AUTHOR_EMAIL: "9+factory[bot]@users.noreply.github.com",
    });

    expect(settings.checkCommand).toBe("npm run check");
    expect(settings.commitAuthor).toEqual({
      name: "factory[bot]",
      email: "9+factory[bot]@users.noreply.github.com",
    });
  });

  it("refuses half a git identity", () => {
    expect(() =>
      readSettings({ ...env, FACTORY_GIT_AUTHOR_NAME: "factory[bot]" })
    ).toThrow(/FACTORY_GIT_AUTHOR_EMAIL/);
  });

  it("reads an API key when model access is set to api-key", () => {
    const settings = readSettings({ ...env, FACTORY_MODEL_ACCESS: "api-key" });

    expect(settings.credentials).toEqual({
      name: "ANTHROPIC_API_KEY",
      value: "api-secret",
    });
  });

  it("takes labels and the run link from the environment", () => {
    const settings = readSettings({
      ...env,
      FACTORY_LABEL_IN_PROGRESS: "bot:working",
      FACTORY_LABEL_REVIEW: "bot:review",
      FACTORY_LABEL_BLOCKED: "bot:blocked",
      FACTORY_LABEL_IMPLEMENT: "bot:implement",
      GITHUB_SERVER_URL: "https://github.com",
      GITHUB_RUN_ID: "99",
      GITHUB_RUN_ATTEMPT: "2",
    });

    expect(settings.labels).toEqual({
      inProgress: "bot:working",
      review: "bot:review",
      implement: "bot:implement",
      blocked: "bot:blocked",
    });
    expect(settings.runId).toBe("99-2");
    expect(settings.runUrl).toBe(
      "https://github.com/acme/widgets/actions/runs/99"
    );
  });

  it("fails naming every missing setting", () => {
    expect(() => readSettings({ GITHUB_REPOSITORY: "acme/widgets" })).toThrow(
      /FACTORY_GITHUB_TOKEN[\s\S]*FACTORY_MODEL[\s\S]*CLAUDE_CODE_OAUTH_TOKEN/
    );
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
    expect(() => parseTriggerEvent("push", labelledPayload)).toThrow(/push/);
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
