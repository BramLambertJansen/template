// Invisible code points in source (lesson #1367): an Edit or a heredoc can write a `\u` escape as the literal code point.
// Format, lint, typecheck and tests stay green, while a reviewer sees nothing, and a bidi control (U+202E) can reorder how
// a line is displayed. This check reads every tracked text file and fails on a line that holds one of these literally:
// the bidi controls (U+061C, U+200E, U+200F, U+202A to U+202E, U+2066 to U+2069), zero width space (U+200B), word joiner
// and the invisible operators (U+2060 to U+2065), the deprecated format characters (U+206A to U+206F), the interlinear
// annotation marks (U+FFF9 to U+FFFB), the Hangul fillers (U+115F, U+1160, U+3164, U+FFA0), the variation selectors
// except the last two (U+FE00 to U+FE0D, U+E0100 to U+E01EF) and the tag characters (U+E0000 to U+E007F), which can hide a
// whole sentence; only a flag emoji of a region (England, Scotland, Wales) may hold them. Not covered, because they have
// honest uses in text and test data: BOM (U+FEFF), zero width joiner and non-joiner (U+200D, U+200C), soft hyphen
// (U+00AD), the marks of Mongolian and Hebrew text (U+180B to U+180F, U+034F) and the selectors for text and emoji display (U+FE0E, U+FE0F). Write a covered code
// point as an escape (`\u200B`) in code, or name it in prose. Channel `strikt` of `pnpm ratchet`: never in the baseline
// and no exception list.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/** @typedef {{ key: string, message: string }} Violation */

const ONZICHTBAAR =
  /[\u061C\u115F\u1160\u200B\u200E\u200F\u202A-\u202E\u2060-\u206F\u3164\uFFA0\uFFF9-\uFFFB\u{E0000}-\u{E007F}]|[\uFE00-\uFE0D]|[\u{E0100}-\u{E01EF}]/u;

/** A flag of a region: the black flag, two to six tag letters or digits and the end tag. */
const REGIOVLAG = /\u{1F3F4}[\u{E0030}-\u{E0039}\u{E0061}-\u{E007A}]{2,6}\u{E007F}/gu;

/** Bytes git also uses to recognize binary: a NUL at the start. */
const BINAIR_PROEF = 8000;

/**
 * Line numbers (from 1) and code points of covered invisible characters.
 * @param {string} text
 * @returns {{ line: number, point: string }[]}
 */
export function invisibleCharLines(text) {
  return text.split(/\r?\n/).flatMap((regel, index) => {
    const treffer = ONZICHTBAAR.exec(regel.replace(REGIOVLAG, ''));
    if (treffer === null) return [];
    const punt = treffer[0].codePointAt(0) ?? 0;
    return [{ line: index + 1, point: `U+${punt.toString(16).toUpperCase().padStart(4, '0')}` }];
  });
}

/**
 * Violations in all tracked text files under `root`.
 * @param {string} root
 * @returns {Violation[]}
 */
export function invisibleCharViolations(root) {
  const files = execFileSync('git', ['ls-files', '-z', '--deduplicate'], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
    .split('\0')
    .filter(Boolean);
  return files.flatMap((file) => {
    /** @type {Buffer} */
    let inhoud;
    try {
      inhoud = readFileSync(path.join(root, file));
    } catch (error) {
      // Only: deleted in the worktree but still tracked, or a directory. Every other read error aborts the check.
      if (error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'EISDIR')) return [];
      throw error;
    }
    if (inhoud.subarray(0, BINAIR_PROEF).includes(0)) return [];
    return invisibleCharLines(inhoud.toString('utf8')).map(({ line, point }) => ({
      key: `${file}:${String(line)}:${point}`,
      message: `invisible code point ${point} written literally; use the escape (\\uXXXX or \\u{XXXXX}; in JSON a surrogate pair) in code (lesson #1367)`,
    }));
  });
}

// Run on its own this file would report nothing and exit with 0; only the ratchet calls the check (lesson #752).
if (import.meta.main) {
  console.error('✗ invisible-chars runs only through the ratchet (channel strict): use `pnpm ratchet`.');
  process.exitCode = 1;
}
