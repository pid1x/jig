// Fails when code under src/ imports against the module direction
// cli → presets → core ← adapters. See CODING_STANDARDS.md.
// Usage: tsx scripts/check-inward-imports.ts (from the repository root)

import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export type SourceFile = { path: string; source: string };
export type Violation = { message: string };

type Module = "core" | "adapters" | "presets" | "cli";

// What each module may import from. cli also wires adapters into presets.
const ALLOWED: Record<Module, Module[]> = {
  core: ["core"],
  adapters: ["adapters", "core"],
  presets: ["presets", "core"],
  cli: ["cli", "presets", "adapters", "core"],
};

const moduleOf = (file: string): Module | null => {
  const match = /^src\/(core|adapters|presets|cli)(\/|$)/.exec(file);
  return match ? (match[1] as Module) : null;
};

// `from "x"`, `import "x"` and `import("x")`. Only relative specifiers can
// point at another module; packages are skipped.
const IMPORT_SPECIFIER = /(?:\bfrom|\bimport)\s*\(?\s*["'](\.[^"']*)["']/g;

export const findOutwardImports = (files: SourceFile[]): Violation[] =>
  files.flatMap((file) => {
    const importer = moduleOf(file.path);
    if (!importer) return [];
    const allowed = ALLOWED[importer];
    return [...file.source.matchAll(IMPORT_SPECIFIER)].flatMap((match) => {
      const specifier = match[1] ?? "";
      const target = path.posix.join(path.posix.dirname(file.path), specifier);
      const imported = moduleOf(target);
      if (!imported || allowed.includes(imported)) return [];
      const message =
        `${file.path} imports "${specifier}" (${imported}), ` +
        `but ${importer} may import only from ${allowed.join(", ")}. ` +
        "Imports point inward: cli → presets → core ← adapters.";
      return [{ message }];
    });
  });

const SOURCE_EXTENSION = /\.(ts|mts|cts|js|mjs|cjs)$/;

const readSourceFiles = (root: string): SourceFile[] => {
  const src = path.join(root, "src");
  if (!existsSync(src)) return [];
  return readdirSync(src, { recursive: true, encoding: "utf8" })
    .map((entry) => path.posix.join("src", entry.replaceAll("\\", "/")))
    .filter((file) => SOURCE_EXTENSION.test(file))
    .map((file) => ({
      path: file,
      source: readFileSync(path.join(root, file), "utf8"),
    }));
};

const isEntryPoint =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntryPoint) {
  const violations = findOutwardImports(readSourceFiles(process.cwd()));
  for (const { message } of violations) console.error(message);
  if (violations.length > 0) process.exit(1);
}
