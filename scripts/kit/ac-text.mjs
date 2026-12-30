// Rule 20 of check-docs (lesson #940): a test change for an AC does not leave the AC text silently untrue.
// A new line `GEWIJZIGD (… <ns>/AC-n …)` in a test file, against the merge-base with origin/main, for an AC that was
// already built there (ADR 0104), means that the test for that AC changed (R-TEST-02). When the list item of that AC in
// the spec is then literally as on the base, the spec may promise something other than test and code (R-WORK-15). When
// the text still holds (only a test name or setup changed), the comment says so with `AC-tekst klopt`. Pure: no fs and
// no git; the trees come from scripts/kit/ac-coverage.mjs.
import { AC_NR, coverageOfSpec, SPEC_FILE, specNames, TEST_FILE } from '../../rails/hooks/lib/ac-coverage.mjs';
import { escape } from '../../rails/hooks/lib/bilingual.mjs';
import { namesOf } from '../../rails/hooks/lib/document-words.mjs';
import { dutchWords } from './ac-check.mjs';
import { isDutch, isEnglish } from './language-detector.mjs';

/** @typedef {import('../../rails/hooks/lib/ac-coverage.mjs').Boom} Boom */
/** @typedef {{ key: string, message: string }} Violation */

// The words come from rails/hooks/lib/bilingual.mjs (spec english-conversion-expand/AC-31).
export const [DUTCH_EXEMPTION, EXEMPTION] = namesOf('acTextHolds', 'AC-tekst klopt');
const [MARKER, MARKER_EN] = namesOf('testChangeMarker', 'GEWIJZIGD');
// An AC id with its prefix as a whole word (`AC_NR`, gebouwd-zonder-nummer/AC-30).
const ID = new RegExp(`(?<![\\w/.-])([\\w.-]+)\\/(${AC_NR})(?![\\w-])`, 'g');
const ONE_ID = new RegExp(ID.source);
// The English word is common, so it is a marker only as a whole word followed by parentheses with an AC id (decision D9).
const ENGLISH_MARKER = new RegExp(`(?<![\\p{L}\\p{N}_])${escape(MARKER_EN)}(?= \\(([^)\\n]*)\\))`, 'u');
// A continuation line of the same comment: `//`, `*`, `#` or `--` (pgTAP) after indentation, without a new GEWIJZIGD marker.
const CONTINUATION = /^\s*(?:\/\/|\*|#|--)/;

/** The English marker of a line, or null. @param {string} line */
function englishMarker(line) {
  const match = ENGLISH_MARKER.exec(line);
  return match !== null && ONE_ID.test(match[1] ?? '') ? match : null;
}

/** A line with the Dutch marker anywhere, or the English one as above. @param {string} line */
function isMarker(line) {
  return line.includes(MARKER) || englishMarker(line) !== null;
}

/** The trimmed marker line with the English marker written as `GEWIJZIGD`, the rest byte for byte (decision D2). @param {string} line */
function canonicalHeading(line) {
  const match = line.includes(MARKER) ? null : englishMarker(line);
  const heading =
    match === null ? line : `${line.slice(0, match.index)}${MARKER}${line.slice(match.index + MARKER_EN.length)}`;
  return heading.trim();
}

/** The lines with `GEWIJZIGD` or `CHANGED`, each with the continuation lines of the same comment. @param {string} text */
function markings(text) {
  const lines = text.replaceAll('\r\n', '\n').split('\n');
  return lines.flatMap((line, index) => {
    if (!isMarker(line)) return [];
    const block = [line];
    for (const next of lines.slice(index + 1)) {
      if (!CONTINUATION.test(next) || isMarker(next)) break;
      block.push(next);
    }
    return [{ heading: canonicalHeading(line), block: block.join('\n') }];
  });
}

/**
 * The parts of a marker block that a translation keeps: the text before the marker word, the sorted AC ids in the
 * parentheses, and the reason after them (the rest of the line and the continuation lines without their comment
 * marks); null when the line has no closing parenthesis.
 * @param {string} block
 */
function markerParts(block) {
  const [heading = '', ...continuation] = block.split('\n');
  const canonical = canonicalHeading(heading);
  const at = canonical.indexOf(MARKER);
  const open = canonical.indexOf('(', at);
  const close = canonical.indexOf(')', open);
  if (at === -1 || open === -1 || close === -1) return null;
  const ids = [...canonical.slice(open, close + 1).matchAll(ID)].map(([, before, ac]) => `${before ?? ''}/${ac ?? ''}`);
  const reason = [canonical.slice(close + 1), ...continuation.map((line) => line.replace(CONTINUATION, ''))]
    .join(' ')
    .replace(/\*\/\s*$/, '')
    .replace(/^\s*:?/, '')
    .trim();
  return { prefix: canonical.slice(0, at), ids: [...new Set(ids)].sort().join(','), reason };
}

/**
 * Check rule 5 of spec english-conversion-comments (D13): a head marker is the translation of a base marker when both
 * have the same text before the marker word and the same set of AC ids, the base reason is Dutch and the head reason
 * English; the marker word may be either language.
 * @param {string} baseBlock
 * @param {string} currentBlock
 */
function isTranslation(baseBlock, currentBlock) {
  const old = markerParts(baseBlock);
  const fresh = markerParts(currentBlock);
  return (
    old !== null &&
    fresh !== null &&
    old.prefix === fresh.prefix &&
    old.ids !== '' &&
    old.ids === fresh.ids &&
    isDutch(old.reason, []) &&
    isEnglish(fresh.reason, [])
  );
}

/**
 * The base marker blocks a translated head marker may claim: every base marker whose line the head keeps unchanged is
 * reserved first (one-to-one), so a kept Dutch marker cannot also cover a new English one.
 * @param {{ heading: string, block: string }[]} baseMarkings
 * @param {{ heading: string, block: string }[]} currentMarkings
 */
function translatable(baseMarkings, currentMarkings) {
  const free = [...baseMarkings];
  for (const { heading } of currentMarkings) {
    const index = free.findIndex((marking) => marking.heading === heading);
    if (index !== -1) free.splice(index, 1);
  }
  return free.map((marking) => marking.block);
}

/** All GEWIJZIGD headers in the test files of a tree, so a moved test file reports nothing new. @param {Boom} boom */
function headingsIn(boom) {
  return new Set(
    boom.files
      .filter((path) => TEST_FILE.test(path))
      .flatMap((path) => markings(boom.read(path) ?? '').map((marking) => marking.heading)),
  );
}

/**
 * The list item of an AC: the line `- **<voor>/AC-n**` and the indented continuation lines, or null.
 * @param {string} text @param {string} id `<voor>/AC-n`
 */
export function acItem(text, id) {
  const lines = text.replaceAll('\r\n', '\n').split('\n');
  const start = lines.findIndex((line) => line.startsWith(`- **${id}**`));
  if (start === -1) return null;
  const end = lines.findIndex((line, index) => index > start && !/^\s+\S/.test(line));
  return lines.slice(start, end === -1 ? lines.length : end).join('\n');
}

/**
 * The spec in the tree with this name or namespace as prefix, or undefined. @param {Boom} boom @param {string} before
 * `names` are the prefixes under which the list item of an own AC can stand (name and namespace).
 * @returns {{ file: string, name: string, names: string[] } | undefined}
 */
function specOf(boom, before) {
  for (const file of boom.files) {
    if (!SPEC_FILE.test(file)) continue;
    const { name, namespace, own } = specNames(file, boom.read(file) ?? '');
    if (own.has(before)) return { file, name, names: [name, ...(namespace === undefined ? [] : [namespace])] };
  }
  return undefined;
}

/**
 * Rule 20: per AC with a new GEWIJZIGD line without `AC-tekst klopt`, whose list item in the spec equals the one on the
 * base and that was built on the base, one violation `docs:ac-tekst:<spec>:<AC-n>`. A spec or AC that did not exist or
 * was not built on the base does not count.
 * @param {{ base: Boom, now: Boom, renamed: Readonly<Record<string, string>> }} stand
 * @returns {Violation[]}
 */
export function acTextViolations({ base, now, renamed }) {
  const old = headingsIn(base);
  /** @type {Map<string, { test: string, before: string, ac: string }>} */
  const touched = new Map();
  for (const test of now.files.filter((path) => TEST_FILE.test(path))) {
    const currentMarkings = markings(now.read(test) ?? '');
    const baseBlocks = translatable(markings(base.read(renamed[test] ?? test) ?? ''), currentMarkings);
    for (const { heading, block } of currentMarkings) {
      if (old.has(heading) || block.includes(DUTCH_EXEMPTION) || block.includes(EXEMPTION)) continue;
      // Each base marker covers one translation only (one-to-one).
      const translated = baseBlocks.findIndex((baseBlock) => isTranslation(baseBlock, block));
      if (translated !== -1) {
        baseBlocks.splice(translated, 1);
        continue;
      }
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
    // Equal with every English word in its Dutch form, so a relabel alone is no text change (decision D2, AC-31).
    if (item === null || previous === null || dutchWords(item) !== dutchWords(previous)) return [];
    // Only an AC that was already built on main: at the build a GEWIJZIGD line names the AC as reason, and the text holds.
    if (!coverageOfSpec({ file: oldPath, text: oldText }, base).built.includes(ac)) return [];
    return [
      {
        key: `docs:ac-tekst:${spec.name}:${ac}`,
        message: `${spec.file}: ${test} got a new CHANGED line for ${id}, but the AC text equals the one on main; if the text still holds (the line names the AC as a reason, or only a test name changed), put "${DUTCH_EXEMPTION}" in the comment, otherwise update the AC (R-WORK-15, lesson #940)`,
      },
    ];
  });
}
