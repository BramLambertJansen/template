// Rule 20 of check-docs (lesson #940): a test change for an AC does not leave the AC text silently untrue.
// A new line `CHANGED (… <ns>/AC-n …)` in a test file, against the merge-base with origin/main, for an AC that was
// already built there (ADR 0104), means that the test for that AC changed (R-TEST-02). When the list item of that AC in
// the spec is then literally as on the base, the spec may promise something other than test and code (R-WORK-15). When
// the text still holds (only a test name or setup changed), the comment says so with `AC text holds`. Pure: no fs and
// no git; the trees come from scripts/kit/ac-coverage.mjs.
import { AC_NR, coverageOfSpec, SPEC_FILE, specNames, TEST_FILE } from '../../rails/hooks/lib/ac-coverage.mjs';
import { wordOf } from '../../rails/hooks/lib/parsed-words.mjs';

/** @typedef {import('../../rails/hooks/lib/ac-coverage.mjs').Tree} Tree */
/** @typedef {{ key: string, message: string }} Violation */

export const EXEMPTION = wordOf('acTextHolds', 'AC text holds');
const MARKER = wordOf('testChangeMarker', 'CHANGED');
// An AC id with its prefix as a whole word (`AC_NR`, gebouwd-zonder-nummer/AC-30).
const ID = new RegExp(`(?<![\\w/.-])([\\w.-]+)\\/(${AC_NR})(?![\\w-])`, 'g');
const ONE_ID = new RegExp(ID.source);
// A continuation line of the same comment: `//`, `*`, `#` or `--` (pgTAP) after indentation, without a new CHANGED marker.
const CONTINUATION = /^\s*(?:\/\/|\*|#|--)/;

// The word is common, so it is a marker only as a whole word followed by parentheses with an AC id.
const MARKED = new RegExp(`(?<![\\p{L}\\p{N}_])${MARKER}(?= \\(([^)\\n]*)\\))`, 'u');

/** @param {string} line */
function isMarker(line) {
  return ONE_ID.test(MARKED.exec(line)?.[1] ?? '');
}

/** The lines with `CHANGED`, each with the continuation lines of the same comment. @param {string} text */
function markings(text) {
  const lines = text.replaceAll('\r\n', '\n').split('\n');
  return lines.flatMap((line, index) => {
    if (!isMarker(line)) return [];
    const block = [line];
    for (const next of lines.slice(index + 1)) {
      if (!CONTINUATION.test(next) || isMarker(next)) break;
      block.push(next);
    }
    return [{ heading: line.trim(), block: block.join('\n') }];
  });
}

/** All CHANGED headers in the test files of a tree, so a moved test file reports nothing new. @param {Tree} tree */
function headingsIn(tree) {
  return new Set(
    tree.files
      .filter((path) => TEST_FILE.test(path))
      .flatMap((path) => markings(tree.read(path) ?? '').map((marking) => marking.heading)),
  );
}

/**
 * The list item of an AC: the line `- **<prefix>/AC-n**` and the indented continuation lines, or null.
 * @param {string} text @param {string} id `<prefix>/AC-n`
 */
export function acItem(text, id) {
  const lines = text.replaceAll('\r\n', '\n').split('\n');
  const start = lines.findIndex((line) => line.startsWith(`- **${id}**`));
  if (start === -1) return null;
  const end = lines.findIndex((line, index) => index > start && !/^\s+\S/.test(line));
  return lines.slice(start, end === -1 ? lines.length : end).join('\n');
}

/**
 * The spec in the tree with this name or namespace as prefix, or undefined. @param {Tree} tree @param {string} before
 * `names` are the prefixes under which the list item of an own AC can stand (name and namespace).
 * @returns {{ file: string, name: string, names: string[] } | undefined}
 */
function specOf(tree, before) {
  for (const file of tree.files) {
    if (!SPEC_FILE.test(file)) continue;
    const { name, namespace, own } = specNames(file, tree.read(file) ?? '');
    if (own.has(before)) return { file, name, names: [name, ...(namespace === undefined ? [] : [namespace])] };
  }
  return undefined;
}

/**
 * Rule 20: per AC with a new CHANGED line without `AC text holds`, whose list item in the spec equals the one on the
 * base and that was built on the base, one violation `docs:ac-text:<spec>:<AC-n>`. A spec or AC that did not exist or
 * was not built on the base does not count.
 * @param {{ base: Tree, now: Tree, renamed: Readonly<Record<string, string>> }} stand
 * @returns {Violation[]}
 */
export function acTextViolations({ base, now, renamed }) {
  const old = headingsIn(base);
  /** @type {Map<string, { test: string, before: string, ac: string }>} */
  const touched = new Map();
  for (const test of now.files.filter((path) => TEST_FILE.test(path))) {
    for (const { heading, block } of markings(now.read(test) ?? '')) {
      if (old.has(heading) || block.includes(EXEMPTION)) continue;
      for (const [, before = '', ac = ''] of heading.matchAll(ID)) touched.set(`${before}/${ac}`, { test, before, ac });
    }
  }
  return [...touched].flatMap(([id, { test, before, ac }]) => {
    const spec = specOf(now, before);
    if (spec === undefined) return [];
    const oldPath = renamed[spec.file] ?? spec.file;
    const oldText = base.read(oldPath) ?? '';
    // The list item can stand under the name or the namespace, just as the coverage counts both.
    const search = (/** @type {string} */ text) =>
      spec.names.map((name) => acItem(text, `${name}/${ac}`)).find((found) => found !== null) ?? null;
    const item = search(now.read(spec.file) ?? '');
    const previous = search(oldText);
    if (item === null || previous === null || item !== previous) return [];
    // Only an AC that was already built on main: at the build a CHANGED line names the AC as reason, and the text holds.
    if (!coverageOfSpec({ file: oldPath, text: oldText }, base).built.includes(ac)) return [];
    return [
      {
        key: `docs:ac-text:${spec.name}:${ac}`,
        message: `${spec.file}: ${test} got a new CHANGED line for ${id}, but the AC text equals the one on main; if the text still holds (the line names the AC as a reason, or only a test name changed), put "${EXEMPTION}" in the comment, otherwise update the AC (R-WORK-15, lesson #940)`,
      },
    ];
  });
}
