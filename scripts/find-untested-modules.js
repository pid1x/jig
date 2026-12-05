// A module is a folder under src/ with an index.ts entry point. Folders that
// only group modules (src/adapters/) have no index.ts and are not modules.
// Once a folder is a module, its subfolders are its private internals, so the
// search stops there.

import { existsSync, readdirSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";

const isTest = (file) => /\.test\.[cm]?[jt]s$/.test(file);

const subfolders = (dir) =>
  readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(dir, entry.name));

const isModule = (dir) => existsSync(join(dir, "index.ts"));

const hasTests = (dir) => {
  const tests = join(dir, "tests");
  return existsSync(tests) && readdirSync(tests).some(isTest);
};

const findModules = (dir) =>
  subfolders(dir).flatMap((folder) =>
    isModule(folder) ? [folder] : findModules(folder)
  );

/**
 * Lists the modules under `srcDir` that have no test in their tests/ folder,
 * as paths relative to the folder that holds `srcDir`.
 * @param {string} srcDir
 * @returns {string[]}
 */
export const findUntestedModules = (srcDir) => {
  if (!existsSync(srcDir)) return [];
  const base = dirname(srcDir);
  return findModules(srcDir)
    .filter((module) => !hasTests(module))
    .map((module) => relative(base, module).split(sep).join("/"))
    .sort();
};
