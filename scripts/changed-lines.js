// Reads `git diff --unified=0` output into the line ranges each file gained
// or changed, and turns them into Stryker --mutate specs for source files.

const FILE_HEADER = /^\+\+\+ (?:b\/(.+)|\/dev\/null)$/;
const HUNK_HEADER = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/;

const addRange = (ranges, file, range) => {
  ranges[file] = [...(ranges[file] ?? []), range];
};

/**
 * @param {string} diffText output of `git diff --unified=0`
 * @returns {Record<string, Array<[number, number]>>} new-side line ranges per file
 */
export const changedLineRanges = (diffText) => {
  const ranges = {};
  let file = null;
  for (const line of diffText.split("\n")) {
    const header = FILE_HEADER.exec(line);
    if (header) {
      file = header[1] ?? null;
      continue;
    }
    const hunk = HUNK_HEADER.exec(line);
    if (!hunk || !file) continue;
    const start = Number(hunk[1]);
    const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
    if (count > 0) addRange(ranges, file, [start, start + count - 1]);
  }
  return ranges;
};

const isSource = (file) =>
  /^src\/.+\.ts$/.test(file) &&
  !/\.test\.ts$/.test(file) &&
  !/(^|\/)tests\//.test(file);

/**
 * @param {Record<string, Array<[number, number]>>} ranges
 * @returns {string[]} specs like `src/core/run.ts:3-5`
 */
export const toMutateSpecs = (ranges) =>
  Object.entries(ranges)
    .filter(([file]) => isSource(file))
    .flatMap(([file, fileRanges]) =>
      fileRanges.map(([start, end]) => `${file}:${start}-${end}`)
    );
