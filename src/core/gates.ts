// The gates a run is judged by: the pre-commit hook, the consumer's check
// scripts and config, the package manifest that names the check command, and
// the factory's config file. A run whose commits touch one ends blocked
// before anything is pushed, so an agent cannot loosen its own checks.

import type { GitHost } from "./ports.js";

/**
 * Paths no run may change unless the consumer's config names others, as
 * globs from the repository root: `*` matches within one path segment, `**`
 * across segments.
 */
export const DEFAULT_PROTECTED_PATHS: readonly string[] = [
  ".husky/**",
  ".githooks/**",
  "scripts/**",
  "package.json",
  "package-lock.json",
  "software-factory.json",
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

export type GateCheck = {
  gitHost: GitHost;
  workdir: string;
  /** Globs of the paths no run may change. */
  protectedPaths: readonly string[];
};

/** Throws, naming the files, if any of the commits touches a gate. */
export const refuseGateChanges = async (
  commits: string[],
  { gitHost, workdir, protectedPaths }: GateCheck
): Promise<void> => {
  if (commits.length === 0) return;
  const patterns = protectedPaths.map(toRegExp);
  const paths = await gitHost.changedPaths({ workdir, commits });
  const touched = [
    ...new Set(
      paths.filter((path) => patterns.some((pattern) => pattern.test(path)))
    ),
  ].sort();
  if (touched.length === 0) return;
  throw new GateTouchedError(
    "The agent's commits change files the checks depend on, so none were " +
      `pushed: ${touched.map((path) => `\`${path}\``).join(", ")}.`
  );
};
