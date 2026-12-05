// Mutation testing, run by scripts/mutate-changed.js on the lines in src/ that
// changed against main. See CODING_STANDARDS.md.

/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
  testRunner: "vitest",
  plugins: ["@stryker-mutator/vitest-runner"],
  reporters: ["clear-text", "progress", "json"],
  // One surviving mutant on a changed line fails the run.
  thresholds: { high: 100, low: 100, break: 100 },
  // Stryker rewrites tsconfig.json for its sandbox through TypeScript's JS
  // API, which TypeScript 7 no longer ships. Our tsconfig has no `extends` or
  // `references` to rewrite, so point Stryker at a file that does not exist
  // and it skips the step.
  tsconfigFile: "no-tsconfig-rewrite.json",
  // The sandbox needs only code and tests; .claude/skills is a symlink it
  // cannot copy.
  ignorePatterns: [".agents", ".claude", "docs", "reports"],
  tempDirName: ".stryker-tmp",
  cleanTempDir: "always",
};
