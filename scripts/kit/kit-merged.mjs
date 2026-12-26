// The shared files of check:kit (spec check-kit-shared): what an app may change in a file of class merged, judged by the
// release that the PR names. kit-compare.mjs calls it. Only `node:` modules and kit-card.mjs. A stub: it names nothing yet.

/** @typedef {import('./kit-card.mjs').FileClass} FileClass */
/** The text of a file, or null when no regular file stands at that path. @typedef {(file: string) => string | null} ReadText */

/**
 * The differences in the shared files of the result: per file its lines, each already made safe for the log and starting
 * with the path. A file without a difference is not in the map.
 * @param {object} input
 * @param {ReadonlyMap<string, FileClass>} input.classes the class of every path of the release
 * @param {ReadonlyMap<string, readonly string[]>} input.appMayAdd per shared file the lists that the app may add to
 * @param {ReadText} input.release a file of the release
 * @param {ReadText} input.result a file of the result
 * @returns {Map<string, string[]>}
 */
export function mergedLines(input) {
  void input;
  return new Map();
}
