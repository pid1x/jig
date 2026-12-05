import { describe, expect, it } from "vitest";
import { changedLineRanges, toMutateSpecs } from "./changed-lines.js";

const diff = (...lines) => lines.join("\n");

describe("changedLineRanges", () => {
  it("reads the new-side line range of each hunk", () => {
    const text = diff(
      "diff --git a/src/core/run.ts b/src/core/run.ts",
      "--- a/src/core/run.ts",
      "+++ b/src/core/run.ts",
      "@@ -10,2 +10,3 @@ export const run",
      "@@ -40 +41 @@"
    );

    expect(changedLineRanges(text)).toEqual({
      "src/core/run.ts": [
        [10, 12],
        [41, 41],
      ],
    });
  });

  it("skips hunks that only delete lines", () => {
    const text = diff("+++ b/src/core/run.ts", "@@ -5,3 +4,0 @@");

    expect(changedLineRanges(text)).toEqual({});
  });

  it("skips deleted files", () => {
    const text = diff("--- a/src/old.ts", "+++ /dev/null", "@@ -1,9 +0,0 @@");

    expect(changedLineRanges(text)).toEqual({});
  });

  it("keeps files apart", () => {
    const text = diff(
      "+++ b/src/a.ts",
      "@@ -1 +1,2 @@",
      "+++ b/src/b.ts",
      "@@ -0,0 +1,4 @@"
    );

    expect(changedLineRanges(text)).toEqual({
      "src/a.ts": [[1, 2]],
      "src/b.ts": [[1, 4]],
    });
  });
});

describe("toMutateSpecs", () => {
  it("formats source ranges the way Stryker's --mutate reads them", () => {
    const ranges = { "src/core/run.ts": [[3, 5]] };

    expect(toMutateSpecs(ranges)).toEqual(["src/core/run.ts:3-5"]);
  });

  it("leaves out tests, test helpers and files outside src", () => {
    const ranges = {
      "src/core/tests/run.test.ts": [[1, 2]],
      "src/core/tests/fixtures.ts": [[1, 2]],
      "scripts/check.js": [[1, 2]],
      "src/core/index.ts": [[7, 7]],
      "src/core/README.md": [[1, 1]],
    };

    expect(toMutateSpecs(ranges)).toEqual(["src/core/index.ts:7-7"]);
  });
});
