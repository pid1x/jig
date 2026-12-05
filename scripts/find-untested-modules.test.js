import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findUntestedModules } from "./find-untested-modules.js";

let root;

const touch = (path) => {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, "");
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "module-tests-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("findUntestedModules", () => {
  it("finds nothing when there is no src folder", () => {
    expect(findUntestedModules(join(root, "src"))).toEqual([]);
  });

  it("accepts a module with a test in its tests folder", () => {
    touch("src/core/index.ts");
    touch("src/core/tests/core.test.ts");

    expect(findUntestedModules(join(root, "src"))).toEqual([]);
  });

  it("reports a module without a tests folder", () => {
    touch("src/core/index.ts");

    expect(findUntestedModules(join(root, "src"))).toEqual(["src/core"]);
  });

  it("reports a module whose tests folder holds no test", () => {
    touch("src/core/index.ts");
    touch("src/core/tests/fixtures.ts");

    expect(findUntestedModules(join(root, "src"))).toEqual(["src/core"]);
  });

  it("finds modules inside grouping folders, which are not modules", () => {
    touch("src/adapters/github/index.ts");
    touch("src/adapters/sandcastle/index.ts");
    touch("src/adapters/sandcastle/tests/runner.test.ts");

    expect(findUntestedModules(join(root, "src"))).toEqual([
      "src/adapters/github",
    ]);
  });

  it("does not look inside a module's private folders", () => {
    touch("src/core/index.ts");
    touch("src/core/tests/core.test.ts");
    touch("src/core/lib/index.ts");

    expect(findUntestedModules(join(root, "src"))).toEqual([]);
  });
});
