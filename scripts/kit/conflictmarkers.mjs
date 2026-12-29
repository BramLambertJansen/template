// Conflict markers (lesson #495): a merge that leaves markers in Markdown, YAML or JSON passed every check; Prettier
// skips `*.md` and `docs/` and tsc/ESLint see only code. This check reads every tracked text file and fails on a line
// that starts in column 1 with `<<<<<<<` or `>>>>>>>` (with or without a label after it), and on `|||||||`
// (diff3) or exactly `=======` between such markers. A lone `=======` is no marker: in Markdown it is a setext
// heading. Channel `strict` of `pnpm ratchet`: never in the baseline and no exception list. When a document must show
// markers, it indents them (code block with four spaces or inside a quote), so they are not in column 1.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/** @typedef {{ key: string, message: string }} Violation */

const BEGIN = /^<{7}(?: |$)/;
const END = /^>{7}(?: |$)/;
const MIDDLE = /^(?:={7}|\|{7}(?: .*)?)$/;

/** Bytes git also uses to recognize binary: a NUL at the start. */
const BINARY_TRIAL = 8000;

/**
 * Line numbers (from 1) with a conflict marker.
 * @param {string} text
 * @returns {number[]}
 */
export function markerLines(text) {
  /** @type {number[]} */
  const lines = [];
  let inside = false;
  text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .forEach((line, index) => {
      if (BEGIN.test(line)) inside = true;
      else if (END.test(line)) inside = false;
      else if (!(inside && MIDDLE.test(line))) return;
      lines.push(index + 1);
    });
  return lines;
}

/** @param {Buffer} content */
function isBinary(content) {
  return content.subarray(0, BINARY_TRIAL).includes(0);
}

/**
 * Violations in all tracked text files under `root`.
 * @param {string} root
 * @returns {Violation[]}
 */
export function conflictMarkerViolations(root) {
  const files = execFileSync('git', ['ls-files', '-z', '--deduplicate'], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
    .split('\0')
    .filter(Boolean);
  return files.flatMap((file) => {
    /** @type {Buffer} */
    let content;
    try {
      content = readFileSync(path.join(root, file));
    } catch (error) {
      // Only: deleted in the worktree but still tracked, or a directory (submodule, symlink to a directory). Every
      // other read error aborts the check instead of silently skipping the file.
      if (error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'EISDIR')) return [];
      throw error;
    }
    if (isBinary(content)) return [];
    return markerLines(content.toString('utf8')).map((line) => ({
      key: `${file}:${String(line)}`,
      message: 'conflict marker from a merge; resolve the conflict and remove the marker (lesson #495)',
    }));
  });
}

// Run on its own this file would report nothing and exit with 0; only the ratchet calls the check (lesson #752).
// So no silent green: point to the gate, like check-docs.mjs.
if (import.meta.main) {
  console.error('✗ conflictmarkers runs only through the ratchet (channel strict): use `pnpm ratchet`.');
  process.exitCode = 1;
}
