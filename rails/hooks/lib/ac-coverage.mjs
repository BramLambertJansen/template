// The AC coverage of specs (ADR 0104, spec gebouwd-zonder-nummer): whether a spec is built follows from the tree. An AC is
// built when a test file from its own `Test:` field (without a valid path there: any test file, AC-31, AC-32) names
// `<namespace>/AC-n` or `<specnaam>/AC-n` as a whole word; a `goedgekeurde` spec is built when every live own AC is,
// otherwise partly (OV-9: without a live AC `not`). Pure: no fs, no git and nothing from scripts/kit, so that the role
// gate loads this without a git layer (the git layer is in scripts/kit/ac-coverage.mjs).
import path from 'node:path';
import { alternation, canonical, conceptOf, escape, readWords, wordPattern } from './parsed-words.mjs';
import { AC_NR, acOrder } from './ac-id.mjs';
import { acIds } from './document-state.mjs';

export { AC_NR } from './ac-id.mjs';

/** @typedef {{ files: readonly string[], read: (path: string) => string | null }} Tree */
/** @typedef {'proposed' | 'approved' | 'withdrawn'} OwnerStatus */
/**
 * `built`, `named` and `living` are AC ids (`AC-n`, `AC-nb`: AC-30) in natural order: `built` the live ACs that a
 * test file that counts for them names, `named` those that any test file names (AC-31); `withdrawn` the own withdrawn
 * ACs (AC-5).
 * @typedef {{ owner: OwnerStatus | undefined, stand: 'not' | 'partly' | 'built', built: string[], named: string[], living: string[], lapsed: string[] }} Coverage
 */

// Test paths from .claude/gates.json (`testPaths`): `*.test.*`, `*.spec.*`, `db/tests/**`, `e2e/**`, `test/**`.
export const TEST_FILE = /(?:^|\/)[^/]+\.(?:test|spec)\.[^/]+$|^(?:db\/tests|e2e|test)\//;
// Specs in docs/specs/ and docs/template/specs/ (framework §10); `_template.md` and the like do not count.
export const SPEC_FILE = /^docs\/(?:template\/)?specs\/[^_/][^/]*\.md$/;
// The ADR status line; group 1 is the raw status, with the mandatory number after `superseded by`.
const ADR_WORDS = readWords('adrStatus').map((word) =>
  word === 'superseded by' ? `${escape(word)} \\d{4}` : escape(word),
);
export const ADR_STATUS = new RegExp(`^Status:\\s*(${ADR_WORDS.join('|')})\\b`, 'm');
// An AC id as a whole word, with an optional prefix `<name>/` (group 1); group 2 is the id (`AC_NR`, AC-30).
export const AC_ID = new RegExp(`(?<![\\w/-])(?:([\\w.-]+)\\/)?(${AC_NR})(?![\\w-])`, 'g');

// The spec status line; group 1 is the word.
export const SPEC_STATUS = new RegExp(`^status:\\s*(${alternation('specStatus')})\\b`, 'm');
// An id with a prefix as a whole word in a test file, as `wholeWord` checks it: the index of one test text.
const NAMED = new RegExp(`(?<![\\w/.-])([\\w.-]+\\/${AC_NR})(?![\\w-])`, 'g');

/**
 * Regex that finds `name` as a whole word: no word character, `/`, `.` or `-` before it (so not in `andere/mijn/AC-1` or
 * `x.mijn/AC-1`), no word character or `-` after it. @param {string} name
 */
export function wholeWord(name) {
  return new RegExp(`(?<![\\w/.-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`);
}

/**
 * Is `ac` of this spec covered by the text of one test file?
 * @param {string} text @param {{ name: string, namespace: string | undefined }} spec @param {string} ac
 */
export function covers(text, spec, ac) {
  const names = [spec.name, ...(spec.namespace === undefined ? [] : [spec.namespace])];
  return names.some((name) => wholeWord(`${name}/${ac}`).test(text));
}

// A withdrawn AC (ADR 0095 point 6): `- **<ns>/AC-n** — Withdrawn by ADR <number> … Was: …`, right after the dash.
const LAPSED_AC = new RegExp(
  `^- \\*\\*([a-z0-9][\\w.-]*)\\/(${AC_NR})\\*\\* — ${alternation('acWithdrawal')} (\\d{4})\\b`,
  'gm',
);

/**
 * The own AC ids (`AC-n`) withdrawn by an ADR that is in the ADR directory next to the spec directory
 * (`docs/template/adr/` for `docs/template/specs/`, otherwise `docs/adr/`) and is `accepted` (gebouwd-zonder-nummer/AC-5).
 * @param {{ file: string, text: string, own: ReadonlySet<string | undefined> }} spec
 * @param {readonly string[]} files @param {(file: string) => string | null} read
 * @returns {Set<string>}
 */
export function lapsedAcs({ file, text, own }, files, read) {
  const map = file.startsWith('docs/template/specs/') ? 'docs/template/adr/' : 'docs/adr/';
  const accepted = (/** @type {string} */ number) =>
    files.some(
      (adr) =>
        adr.startsWith(`${map}${number}-`) &&
        !adr.slice(map.length).includes('/') &&
        adr.endsWith('.md') &&
        adrStatus(read(adr) ?? '') === 'accepted',
    );
  return new Set(
    [...text.replaceAll('\r\n', '\n').matchAll(LAPSED_AC)]
      .filter(([, name, , number = '']) => own.has(name) && accepted(number))
      .map(([, , id = '']) => id),
  );
}

/** The owner status of a spec. @param {string} text @returns {OwnerStatus | undefined} */
export function ownerStatus(text) {
  const word = SPEC_STATUS.exec(text)?.[1];
  return word === 'approved' || word === 'proposed' || word === 'withdrawn' ? word : undefined;
}

/** The status of an ADR (`accepted`, `superseded by 0012`, …), or undefined. @param {string} text @returns {string | undefined} */
export function adrStatus(text) {
  return ADR_STATUS.exec(text)?.[1];
}

/** Name and namespace of a spec, and the prefixes of its own ACs. @param {string} file @param {string} text */
export function specNames(file, text) {
  const name = path.posix.basename(file, '.md');
  const namespace = /^namespace:\s*(\S+)\s*$/m.exec(text)?.[1];
  return { name, namespace, own: new Set([name, namespace]) };
}

/** Unique ids in natural order (AC-5, AC-5b, AC-10; AC-30). @param {readonly string[]} ids */
const ascending = (ids) => [...new Set(ids)].sort(acOrder);

// An AC item: `- **<ns>/AC-n**` (`AC_NR`, gebouwd-zonder-nummer/AC-30) in column 0 plus the continuation lines up to a
// line that starts with `-` or `#` or is empty; rule 14 of check-docs.mjs and ac-check.mjs read it too.
export const AC_ITEM = new RegExp(
  `^- \\*\\*([a-z0-9][\\w.-]*)\\/(${AC_NR})\\*\\*[^\\n]*(?:\\n(?![-#]|[ \\t]*$)[^\\n]*)*`,
  'gm',
);
// The markers of rule 14 do not count as a change (owner decision 2026-11-19); `(not yet built)` is no marker of rule 14
// and stays.
export const MARKERS = conceptOf('pathMarker').words.filter((word) => word !== '(not yet built)');
// Not directly after a backtick: `` `Test:` `` as code in the text is no field and may not swallow the real field. It is a
// common word, so it also needs no letter before it.
export const LABEL = `(?<![\`\\p{L}\\p{N}_])${wordPattern('testField', 'Test:')}`;
// A `Test:` path with the marker after it: after whitespace with at most one line break, like rule 14 (ac-toets/AC-7).
export const CHECK_WITH_MARKER = new RegExp(
  `${LABEL}\\s+\`([^\`\\n]*)\`(?:(?:[ \\t]*\\n)?[ \\t]*(${MARKERS.map(escape).join('|')}))?`,
  'gu',
);
const WITH_EXTENSION = /[^/]+\.[a-z0-9]+$/i;

/** A test path with extension and without placeholder (ac-toets/AC-1). @param {string} path */
export function validPath(path) {
  return !path.includes('<') && TEST_FILE.test(path) && WITH_EXTENSION.test(path);
}

/**
 * The paths of the `Test:` fields that count per own AC (AC-32): a valid path without a marker or with `(new)`. The
 * fields of two items with the same id add up. An AC whose valid paths are all marked withdrawn or example has an empty
 * entry; an AC without any valid path has no entry.
 * @param {string} text @param {ReadonlySet<string | undefined>} own @returns {Map<string, string[]>}
 */
function checkPaths(text, own) {
  /** @type {Map<string, string[]>} */
  const paths = new Map();
  for (const [item, before, ac = ''] of text.replaceAll('\r\n', '\n').matchAll(AC_ITEM)) {
    if (!own.has(before)) continue;
    const valid = [...item.matchAll(CHECK_WITH_MARKER)].filter(([, path = '']) => validPath(path));
    if (valid.length === 0) continue;
    const fields = valid
      .filter(([, , mark]) => mark === undefined || canonical('pathMarker', mark) === '(new)')
      .map(([, path = '']) => path);
    paths.set(ac, [...(paths.get(ac) ?? []), ...fields]);
  }
  return paths;
}

/** The index per tree, so that `coverageOfSpec` reads the test files of the same tree once. */
/** @typedef {{ perFile: ReadonlyMap<string, ReadonlySet<string>>, all: ReadonlySet<string> }} Index the named ids per test file and in all of them */
/** @type {WeakMap<Tree, Index>} */
const INDEX = new WeakMap();

/** The ids with a prefix that each test file of the tree names as a whole word. @param {Tree} tree @returns {Index} */
function namedInTests(tree) {
  const known = INDEX.get(tree);
  if (known !== undefined) return known;
  const perFile = new Map(
    tree.files
      .filter((path) => TEST_FILE.test(path))
      .map((path) => [path, new Set([...(tree.read(path) ?? '').matchAll(NAMED)].map(([, id = '']) => id))]),
  );
  const index = { perFile, all: new Set([...perFile.values()].flatMap((ids) => [...ids])) };
  INDEX.set(tree, index);
  return index;
}

/**
 * The state of a spec from its owner status and a set of its live ACs: `built`, or `named` for the rules that write
 * to the baseline (AC-22, AC-23).
 * @param {OwnerStatus | undefined} owner @param {readonly string[]} ids @param {readonly string[]} living
 * @returns {Coverage['stand']}
 */
export function stateOf(owner, ids, living) {
  if (owner !== 'approved' || ids.length === 0) return 'not';
  return ids.length === living.length ? 'built' : 'partly';
}

/**
 * The coverage of one spec against the index of the tree.
 * @param {{ file: string, text: string }} spec @param {Tree} tree @param {Index} index
 * @returns {Coverage}
 */
function coverageWith({ file, text }, tree, index) {
  const { name, namespace, own } = specNames(file, text);
  // An own AC is a list item `- **<naam of namespace>/AC-n**`; another prefix is a cross-reference.
  const ownAcs = [...acIds(text).all].flatMap((id) => {
    const [before = '', ac = ''] = id.split('/');
    return own.has(before) ? [ac] : [];
  });
  const lapsed = lapsedAcs({ file, text, own }, tree.files, tree.read);
  const living = ascending(ownAcs.filter((ac) => !lapsed.has(ac)));
  const names = [name, ...(namespace === undefined ? [] : [namespace])];
  const fields = checkPaths(text, own);
  const namesAc = (/** @type {ReadonlySet<string> | undefined} */ ids, /** @type {string} */ ac) =>
    ids !== undefined && names.some((before) => ids.has(`${before}/${ac}`));
  const named = living.filter((ac) => namesAc(index.all, ac));
  const built = named.filter((ac) => {
    const paths = fields.get(ac);
    return paths === undefined || paths.some((path) => namesAc(index.perFile.get(path), ac));
  });
  const owner = ownerStatus(text);
  const stand = stateOf(owner, built, living);
  return { owner, stand, built, named, living, lapsed: ascending([...lapsed]) };
}

/**
 * The coverage of one spec; `tree` supplies the test files and the ADR directory.
 * @param {{ file: string, text: string }} spec @param {Tree} tree @returns {Coverage}
 */
export function coverageOfSpec(spec, tree) {
  return coverageWith(spec, tree, namedInTests(tree));
}

/**
 * The coverage of every spec file (`SPEC_FILE`) in the tree.
 * @param {Tree} tree @returns {Map<string, Coverage>}
 */
export function acCoverage(tree) {
  const index = namedInTests(tree);
  /** @type {Map<string, Coverage>} */
  const card = new Map();
  for (const file of tree.files) {
    if (!SPEC_FILE.test(file)) continue;
    const text = tree.read(file);
    if (text !== null) card.set(file, coverageWith({ file, text }, tree, index));
  }
  return card;
}
