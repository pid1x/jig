// Mutation-tests only the lines in src/ that changed against main, and fails
// if a single mutant survives. A surviving mutant is a change to the code that
// no test notices.
// Usage: node scripts/mutate-changed.js
// MUTATE_BASE=<ref> compares against another ref than main.

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { changedLineRanges, toMutateSpecs } from "./changed-lines.js";

const git = (...args) =>
  execFileSync("git", args, { encoding: "utf8", stdio: "pipe" }).trim();

const tryGit = (...args) => {
  try {
    return git(...args);
  } catch {
    return null;
  }
};

const findBase = () =>
  process.env.MUTATE_BASE ??
  tryGit("merge-base", "HEAD", "origin/main") ??
  tryGit("merge-base", "HEAD", "main") ??
  "HEAD";

const untrackedRanges = () =>
  Object.fromEntries(
    git("ls-files", "--others", "--exclude-standard", "--", "src")
      .split("\n")
      .filter(Boolean)
      .map((file) => {
        const lines = readFileSync(file, "utf8").split("\n").length;
        return [file, [[1, lines]]];
      })
  );

const base = findBase();
const diff = git("diff", "--unified=0", "--no-color", base, "--", "src");
const specs = toMutateSpecs({
  ...changedLineRanges(diff),
  ...untrackedRanges(),
});

if (specs.length === 0) {
  console.log(`No changed source lines in src/ against ${base}.`);
  process.exit(0);
}

const REPORT = "reports/mutation/mutation.json";

rmSync(REPORT, { force: true });
const stryker = spawnSync(
  "npx",
  ["stryker", "run", "--mutate", specs.join(",")],
  { stdio: "inherit" }
);

if (stryker.status !== 0 && !existsSync(REPORT)) {
  console.error(`
Stryker could not finish (exit ${stryker.status}); see its output above. This
is a broken setup, not a surviving mutant.`);
  process.exit(1);
}

if (stryker.status !== 0) {
  console.error(`
Mutation testing failed: a mutant survived on a line you changed, so no test
notices that change. For each survivor listed above, write a test that fails
when the code is changed that way, through the module's index.ts.

If a mutant truly cannot matter (a log line's wording), disable it on that
line with a reason a reviewer can judge:
  // Stryker disable next-line all: <why this mutant cannot matter>

When you are done, run \`npm run check\` and commit again.`);
  process.exit(1);
}
