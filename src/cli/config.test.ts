import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_PROTECTED_PATHS } from "../core/gates.js";
import { parseConfig, readConfig } from "./config.js";

describe("readConfig", () => {
  it("reads and parses the file at the path", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "factory-config-"));
    const file = path.join(dir, "software-factory.json");
    await writeFile(file, JSON.stringify({ checkCommand: "make test" }));

    expect((await readConfig(file)).checkCommand).toBe("make test");
  });

  it("reads this repository's own config, which its workflows use", async () => {
    const file = new URL("../../software-factory.json", import.meta.url);

    expect(await readConfig(file.pathname)).toMatchObject({
      checkCommand: "npm run check",
      model: { access: "oauth-token" },
    });
  });

  it("fails naming the path when there is no file", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "factory-config-"));
    const file = path.join(dir, "software-factory.json");

    await expect(readConfig(file)).rejects.toThrow(`No config file at ${file}`);
  });

  it("keeps the file system's error as the cause", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "factory-config-"));

    await expect(readConfig(path.join(dir, "none.json"))).rejects.toMatchObject(
      { cause: { code: "ENOENT" } }
    );
  });
});

describe("parseConfig", () => {
  it("fills every option it is not given with its documented default", () => {
    expect(parseConfig("{}", "factory.json")).toEqual({
      labels: {
        implement: "agent:implement",
        review: "agent:review",
        inProgress: "agent:in-progress",
        blocked: "agent:blocked",
      },
      checkCommand: undefined,
      model: { name: "opus", access: "oauth-token" },
      protectedPaths: DEFAULT_PROTECTED_PATHS,
    });
  });

  it("protects the hook, the check scripts and this config file by default", () => {
    expect(parseConfig("{}", "factory.json").protectedPaths).toEqual(
      expect.arrayContaining([
        ".husky/**",
        "package.json",
        "package-lock.json",
        "software-factory.json",
      ])
    );
  });

  it("takes the protected paths from the file, replacing the default", () => {
    const text = JSON.stringify({ protectedPaths: ["Makefile", "ci/**"] });

    expect(parseConfig(text, "factory.json").protectedPaths).toEqual([
      "Makefile",
      "ci/**",
    ]);
  });

  it("takes labels, the check command and model access from the file", () => {
    const text = JSON.stringify({
      labels: { review: "bot:review", blocked: "bot:blocked" },
      checkCommand: "make test",
      model: { name: "sonnet", access: "api-key" },
      protectedPaths: ["Makefile"],
    });

    expect(parseConfig(text, "factory.json")).toEqual({
      labels: {
        implement: "agent:implement",
        review: "bot:review",
        inProgress: "agent:in-progress",
        blocked: "bot:blocked",
      },
      checkCommand: "make test",
      model: { name: "sonnet", access: "api-key" },
      protectedPaths: ["Makefile"],
    });
  });

  it("fails naming the file and the bad field", () => {
    const text = JSON.stringify({ model: { access: "password" } });

    expect(() => parseConfig(text, "factory.json")).toThrow(
      /factory\.json[\s\S]*model\.access/
    );
  });

  it("fails naming a field it does not know, so a typo is not ignored", () => {
    const text = JSON.stringify({ labels: { reveiw: "bot:review" } });

    expect(() => parseConfig(text, "factory.json")).toThrow(
      /factory\.json[\s\S]*reveiw[\s\S]*labels/
    );
  });

  it("fails naming the file when it is not JSON", () => {
    expect(() => parseConfig("labels: {}", "factory.json")).toThrow(
      /factory\.json is not valid JSON/
    );
  });

  it("keeps the JSON parser's error as the cause", () => {
    expect(() => parseConfig("labels: {}", "factory.json")).toThrow(
      expect.objectContaining({ cause: expect.any(SyntaxError) })
    );
  });
});
