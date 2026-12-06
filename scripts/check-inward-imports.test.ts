import { describe, expect, it } from "vitest";
import { findOutwardImports } from "./check-inward-imports.js";

describe("findOutwardImports", () => {
  it("reports core importing an adapter", () => {
    const violations = findOutwardImports([
      {
        path: "src/core/run.ts",
        source: 'import { gitHost } from "../adapters/github/git-host.js";\n',
      },
    ]);

    expect(violations).toHaveLength(1);
  });

  it.each([
    ["src/core/run.ts", "./../presets/implement/task.js"],
    ["src/core/run.ts", "../cli/main.js"],
    ["src/presets/implement/task.ts", "../../cli/main.js"],
    ["src/presets/review/task.ts", "../../adapters/github/git-host.js"],
    ["src/adapters/github/git-host.ts", "../../presets/review/task.js"],
    ["src/adapters/sandcastle/runner.ts", "../../cli/main.js"],
  ])("reports %s importing %s", (importer, specifier) => {
    const violations = findOutwardImports([
      { path: importer, source: `import { x } from "${specifier}";\n` },
    ]);

    expect(violations).toHaveLength(1);
  });

  it.each([
    ["src/cli/main.ts", "../presets/implement/task.js"],
    ["src/cli/main.ts", "../adapters/github/git-host.js"],
    ["src/presets/review/task.ts", "../../core/task.js"],
    ["src/adapters/github/git-host.ts", "../../core/ports.js"],
    ["src/core/run.ts", "./ports.js"],
    ["src/core/run.ts", "zod"],
  ])("allows %s importing %s", (importer, specifier) => {
    const violations = findOutwardImports([
      { path: importer, source: `import { x } from "${specifier}";\n` },
    ]);

    expect(violations).toEqual([]);
  });

  it.each([
    'export { x } from "../cli/main.js";',
    'import "../cli/main.js";',
    'const main = await import("../cli/main.js");',
    "import type { X } from '../cli/main.js';",
  ])("reports the import in `%s`", (source) => {
    const violations = findOutwardImports([
      { path: "src/core/run.ts", source },
    ]);

    expect(violations).toHaveLength(1);
  });

  it("names the offending import and the allowed direction", () => {
    const [violation] = findOutwardImports([
      {
        path: "src/core/run.ts",
        source: 'import { gitHost } from "../adapters/github/git-host.js";\n',
      },
    ]);

    expect(violation?.message).toBe(
      'src/core/run.ts imports "../adapters/github/git-host.js" (adapters), ' +
        "but core may import only from core. " +
        "Imports point inward: cli → presets → core ← adapters."
    );
  });
});
