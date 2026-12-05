// Fails when a module in src/ has no tests. A module is a deep module: its
// tests, through its index.ts, are how a change to its internals stays safe.
// Usage: node scripts/check-module-tests.js

import { findUntestedModules } from "./find-untested-modules.js";

const untested = findUntestedModules("src");

if (untested.length > 0) {
  console.error("These modules have no tests:\n");
  for (const module of untested) console.error(`  ${module}/`);
  console.error(`
Add a tests/ folder to each module with at least one *.test.ts. The tests
import the module through its index.ts, never its internals, so a refactor
inside the module leaves them alone. See CODING_STANDARDS.md.

When you are done, run \`npm run check\` and commit again.`);
  process.exit(1);
}
