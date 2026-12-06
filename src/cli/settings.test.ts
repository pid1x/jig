import { describe, expect, it } from "vitest";
import { parseConfig } from "./config.js";
import { readSettings } from "./settings.js";

const env = {
  FACTORY_GITHUB_TOKEN: "app-token",
  GITHUB_REPOSITORY: "acme/widgets",
  GITHUB_EVENT_NAME: "issues",
  GITHUB_EVENT_PATH: "/tmp/event.json",
  CLAUDE_CODE_OAUTH_TOKEN: "oauth-secret",
};

const defaults = parseConfig("{}", "software-factory.json");

const failure = (values: Record<string, string | undefined>) => {
  try {
    readSettings(values, defaults);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error("readSettings did not fail");
};

const HEADING = "The factory is missing settings. Set them in the workflow:\n";

describe("readSettings failing", () => {
  it("names only the missing model token when the rest is set", () => {
    expect(failure({ ...env, CLAUDE_CODE_OAUTH_TOKEN: undefined })).toBe(
      `${HEADING}✖ CLAUDE_CODE_OAUTH_TOKEN is not set`
    );
  });

  it("names an empty setting as empty", () => {
    expect(failure({ ...env, CLAUDE_CODE_OAUTH_TOKEN: "" })).toBe(
      `${HEADING}✖ CLAUDE_CODE_OAUTH_TOKEN is empty`
    );
  });

  it("names each missing env setting, one per line", () => {
    expect(failure({ CLAUDE_CODE_OAUTH_TOKEN: "oauth-secret" })).toBe(
      HEADING +
        [
          "✖ FACTORY_GITHUB_TOKEN is not set\n  → at FACTORY_GITHUB_TOKEN",
          "✖ GITHUB_REPOSITORY is not set\n  → at GITHUB_REPOSITORY",
          "✖ GITHUB_EVENT_NAME is not set\n  → at GITHUB_EVENT_NAME",
          "✖ GITHUB_EVENT_PATH is not set\n  → at GITHUB_EVENT_PATH",
        ].join("\n")
    );
  });

  it("names the env settings and the model token on separate lines", () => {
    const values = { ...env, FACTORY_GITHUB_TOKEN: "" };

    expect(failure({ ...values, CLAUDE_CODE_OAUTH_TOKEN: "" })).toBe(
      HEADING +
        "✖ FACTORY_GITHUB_TOKEN is empty\n  → at FACTORY_GITHUB_TOKEN\n" +
        "✖ CLAUDE_CODE_OAUTH_TOKEN is empty"
    );
  });

  it.each(["acme", "acme/widgets/extra", "/acme/widgets", "acme/"])(
    "refuses the repository %j, which is not owner/repo",
    (repository) => {
      expect(failure({ ...env, GITHUB_REPOSITORY: repository })).toBe(
        `${HEADING}✖ GITHUB_REPOSITORY must look like owner/repo\n  → at GITHUB_REPOSITORY`
      );
    }
  );

  it.each([
    ["FACTORY_GIT_AUTHOR_NAME", "FACTORY_GIT_AUTHOR_EMAIL"],
    ["FACTORY_GIT_AUTHOR_EMAIL", "FACTORY_GIT_AUTHOR_NAME"],
  ])("refuses %s without %s", (set, missing) => {
    expect(failure({ ...env, [set]: "factory[bot]" })).toBe(
      `${HEADING}✖ ${missing} is not set; set both parts of the git identity or neither\n  → at ${missing}`
    );
  });
});

describe("readSettings", () => {
  it("splits the repository into owner and repo", () => {
    const settings = readSettings(env, defaults);

    expect([settings.owner, settings.repo]).toEqual(["acme", "widgets"]);
  });

  it("counts a run without an attempt as the first attempt", () => {
    const settings = readSettings({ ...env, GITHUB_RUN_ID: "99" }, defaults);

    expect(settings.runId).toBe("99-1");
  });

  it.each([
    { GITHUB_RUN_ID: "99" },
    { GITHUB_SERVER_URL: "https://github.com" },
  ])("links no run without both the server and the run: %j", (ci) => {
    expect(readSettings({ ...env, ...ci }, defaults).runUrl).toBeUndefined();
  });
});
