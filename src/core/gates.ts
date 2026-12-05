// The gates a run is judged by: the pre-commit hook and the consumer's check
// scripts and config. A run whose commits touch one ends blocked before
// anything is pushed, so an agent cannot loosen its own checks.

import type { GitHost } from "./ports.js";

/**
 * Paths no run may change, as globs from the repository root: `*` matches
 * within one path segment, `**` across segments.
 */
export const PROTECTED_PATHS: readonly string[] = [
  ".husky/**",
  ".githooks/**",
  "scripts/**",
  ".oxlintrc.json",
  ".eslintrc*",
  "eslint.config.*",
  ".prettierrc*",
  ".prettierignore",
  "prettier.config.*",
  ".lintstagedrc*",
  "lint-staged.config.*",
  "vitest.config.*",
  "vitest.workspace.*",
  "tsconfig*.json",
];

export class GateTouchedError extends Error {
  override name = "GateTouchedError";
}

const escape = (text: string) => text.replace(/[.+?^${}()|[\]\\]/g, "\\$&");

const toRegExp = (glob: string): RegExp => {
  const source = glob
    .split("**")
    .map((part) => part.split("*").map(escape).join("[^/]*"))
    .join(".*");
  return new RegExp(`^${source}$`);
};

const PROTECTED = PROTECTED_PATHS.map(toRegExp);

const isProtected = (path: string): boolean =>
  PROTECTED.some((pattern) => pattern.test(path));

/** Throws, naming the files, if any of the commits touches a gate. */
export const refuseGateChanges = async (
  commits: string[],
  { gitHost, workdir }: { gitHost: GitHost; workdir: string }
): Promise<void> => {
  if (commits.length === 0) return;
  const paths = await gitHost.changedPaths({ workdir, commits });
  const touched = [...new Set(paths.filter(isProtected))].sort();
  if (touched.length === 0) return;
  throw new GateTouchedError(
    "The agent's commits change files the checks depend on, so none were " +
      `pushed: ${touched.map((path) => `\`${path}\``).join(", ")}.`
  );
};
