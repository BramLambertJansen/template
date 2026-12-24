// Skeleton (spec guard-shrink): final signatures, no behaviour yet.

/** @typedef {{ label: string, value: string, items: string[], rows: string[] }} SignalLine */
/** @typedef {'base' | 'head'} Side */
/** @typedef {(side: Side, file: string) => string | null} Read null: the file is not there */

/** @param {string} text @param {string} file @returns {{ assertions: number, rows: number } | null} null: unreadable */
export function countsOf(text, file) {
  throw new Error(`not implemented: ${file} ${String(text.length)}`);
}

/** @param {readonly string[]} paths the changed paths @param {Read} read @returns {SignalLine} */
export function guardFilesLine(paths, read) {
  throw new Error(`not implemented: ${String(paths.length)} ${typeof read}`);
}
