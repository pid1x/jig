import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const script = path.resolve(import.meta.dirname, "check-inward-imports.ts");

const runIn = (cwd: string) =>
  spawnSync(
    process.execPath,
    ["--import", import.meta.resolve("tsx"), script],
    {
      cwd,
      encoding: "utf8",
    }
  );

const repoWith = (files: Record<string, string>) => {
  const root = mkdtempSync(path.join(tmpdir(), "inward-imports-"));
  for (const [file, source] of Object.entries(files)) {
    mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
    writeFileSync(path.join(root, file), source);
  }
  return root;
};

describe("check-inward-imports", () => {
  it("fails and names the import when src has an outward import", () => {
    const root = repoWith({
      "src/core/run.ts": 'import { main } from "../cli/main.js";\n',
      "src/cli/main.ts": "export const main = () => {};\n",
    });

    const result = runIn(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'src/core/run.ts imports "../cli/main.js" (cli)'
    );
  });

  it("passes when every import points inward", () => {
    const root = repoWith({
      "src/core/run.ts": "export const run = () => {};\n",
      "src/cli/main.ts": 'import { run } from "../core/run.js";\n',
    });

    expect(runIn(root).status).toBe(0);
  });

  it("passes when there is no src directory", () => {
    expect(runIn(repoWith({})).status).toBe(0);
  });
});
