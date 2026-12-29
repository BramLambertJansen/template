// The AC coverage of specs (ADR 0104, spec gebouwd-zonder-nummer): whether a spec is built follows from the tree. An AC is
// built when a test file from its own `Test:` field (without a valid path there: any test file, AC-31, AC-32) names
// `<namespace>/AC-n` or `<specnaam>/AC-n` as a whole word; a `goedgekeurde` spec is built when every live own AC is,
// otherwise partly (OV-9: without a live AC `niet`). Pure: no fs, no git and nothing from scripts/kit, so that the role
// gate loads this without a git layer (the git layer is in scripts/kit/ac-dekking.mjs).
import path from 'node:path';
import { alternation, canonical, conceptOf, escape, longestFirst, readWords } from './bilingual.mjs';
import { AC_NR, acOrder } from './ac-id.mjs';
import { acIds } from './document-state.mjs';

export { AC_NR } from './ac-id.mjs';

/** @typedef {{ files: readonly string[], read: (path: string) => string | null }} Boom */
/** @typedef {'voorstel' | 'goedgekeurd' | 'vervallen'} OwnerStatus */
/**
 * `gebouwd`, `genoemd` and `levend` are AC ids (`AC-n`, `AC-nb`: AC-30) in natural order: `gebouwd` the live ACs that a
 * test file that counts for them names, `genoemd` those that any test file names (AC-31); `vervallen` the own withdrawn
 * ACs (AC-5).
 * @typedef {{ owner: OwnerStatus | undefined, stand: 'niet' | 'deels' | 'gebouwd', built: string[], named: string[], living: string[], lapsed: string[] }} Coverage
 */

// Test paths from .claude/gates.json (`testpaden`): `*.test.*`, `*.spec.*`, `db/tests/**`, `e2e/**`, `test/**`.
export const TEST_FILE = /(?:^|\/)[^/]+\.(?:test|spec)\.[^/]+$|^(?:db\/tests|e2e|test)\//;
// Specs in docs/specs/ and docs/template/specs/ (framework §10); `_template.md` and the like do not count.
export const SPEC_FILE = /^docs\/(?:template\/)?specs\/[^_/][^/]*\.md$/;
// The ADR status line in Dutch or English (spec english-conversion-expand/AC-8); group 1 is the raw status, with the
// mandatory number after `vervangen door` or `superseded by`. `adrStatus` gives the canonical Dutch form (decision D2).
const ADR_WORDS = readWords('adrStatus').map((word) =>
  canonical('adrStatus', word) === 'vervangen door' ? `${escape(word)} \\d{4}` : escape(word),
);
export const ADR_STATUS = new RegExp(`^Status:\\s*(${ADR_WORDS.join('|')})\\b`, 'm');
// An AC id as a whole word, with an optional prefix `<naam>/` (group 1); group 2 is the id (`AC_NR`, AC-30).
export const AC_ID = new RegExp(`(?<![\\w/-])(?:([\\w.-]+)\\/)?(${AC_NR})(?![\\w-])`, 'g');

// The spec status line in Dutch or English plus the legacy `gebouwd`; group 1 is the raw word (AC-8). `eigenaarStatus`
// gives the canonical Dutch status.
export const SPEC_STATUS = new RegExp(
  `^status:\\s*(${longestFirst([...readWords('specStatus'), 'gebouwd']).map(escape).join('|')})\\b`,
  'm',
);
// `built` is no owner status but is refused as `gebouwd` is (spec english-conversion-expand/AC-6, decision D7).
const BUILT_LINE = /^status:[ \t]*(?:gebouwd|built)\b[^\n]*$/m;
// An id with a prefix as a whole word in a test file, as `heelWoord` checks it: the index of one test text.
const NAMED = new RegExp(`(?<![\\w/.-])([\\w.-]+\\/${AC_NR})(?![\\w-])`, 'g');

/**
 * Regex that finds `naam` as a whole word: no word character, `/`, `.` or `-` before it (so not in `andere/mijn/AC-1` or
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

// A withdrawn AC (ADR 0095 point 6): `- **<ns>/AC-n** — Vervallen door ADR <nummer> … Was: …`, right after the dash.
// `Withdrawn by ADR` reads as `Vervallen door ADR` (spec english-conversion-expand/AC-11).
const LAPSED_AC = new RegExp(
  `^- \\*\\*([a-z0-9][\\w.-]*)\\/(${AC_NR})\\*\\* — ${alternation('acWithdrawal')} (\\d{4})\\b`,
  'gm',
);

/**
 * The own AC ids (`AC-n`) withdrawn by an ADR that is in the ADR directory next to the spec directory
 * (`docs/template/adr/` for `docs/template/specs/`, otherwise `docs/adr/`) and is `geaccepteerd` (gebouwd-zonder-nummer/AC-5).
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
        adrStatus(read(adr) ?? '') === 'geaccepteerd',
    );
  return new Set(
    [...text.replaceAll('\r\n', '\n').matchAll(LAPSED_AC)]
      .filter(([, name, , number = '']) => own.has(name) && accepted(number))
      .map(([, , id = '']) => id),
  );
}

/**
 * The owner status of a spec; an old `status: gebouwd` (with any comment) counts as `goedgekeurd` (AC-17).
 * @param {string} text @returns {OwnerStatus | undefined}
 */
export function ownerStatus(text) {
  const raw = SPEC_STATUS.exec(text)?.[1];
  const status = raw === 'gebouwd' ? raw : canonical('specStatus', raw ?? '');
  if (status === 'gebouwd' || status === 'goedgekeurd') return 'goedgekeurd';
  return status === 'voorstel' || status === 'vervallen' ? status : undefined;
}

/**
 * The canonical Dutch status of an ADR (`geaccepteerd`, `vervangen door 0012`, …) from its Dutch or English status line,
 * or undefined (spec english-conversion-expand/AC-8, decision D2).
 * @param {string} text @returns {string | undefined}
 */
export function adrStatus(text) {
  const raw = ADR_STATUS.exec(text)?.[1];
  if (raw === undefined) return undefined;
  const number = / (\d{4})$/.exec(raw)?.[1];
  const word = canonical('adrStatus', number === undefined ? raw : raw.slice(0, -5));
  if (word === undefined) return undefined;
  return number === undefined ? word : `${word} ${number}`;
}

/** The literal status line if it starts with `status: gebouwd`, otherwise null. @param {string} text */
export function builtLine(text) {
  return BUILT_LINE.exec(text.replaceAll('\r\n', '\n'))?.[0] ?? null;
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
// line that starts with `-` or `#` or is empty; rule 14 of check-docs.mjs and ac-toets.mjs read it too.
export const AC_ITEM = new RegExp(
  `^- \\*\\*([a-z0-9][\\w.-]*)\\/(${AC_NR})\\*\\*[^\\n]*(?:\\n(?![-#]|[ \\t]*$)[^\\n]*)*`,
  'gm',
);
// The words come from ./bilingual.mjs in Dutch and English (spec english-conversion-expand/AC-10, AC-12).
// The markers of rule 14 do not count as a change (owner decision 2026-11-19); `(nog niet gebouwd)` is no marker of
// rule 14 and stays.
export const MARKERS = conceptOf('pathMarker').pairs.filter(([nl]) => nl !== '(nog niet gebouwd)');
// Not directly after a backtick: `` `Toets:` `` as code in the text is no field and may not swallow the real field. The
// English `Test:` is a common word, so it also needs no letter before it (decision D9).
export const LABEL = `(?:${conceptOf('testField')
  .pairs.map(([nl, en]) => `(?<!\`)${escape(nl)}|(?<![\`\\p{L}\\p{N}_])${escape(en)}`)
  .join('|')})`;
// A `Toets:` path with the marker after it: after whitespace with at most one line break, like rule 14 (ac-toets/AC-7).
export const CHECK_WITH_MARKER = new RegExp(
  `${LABEL}\\s+\`([^\`\\n]*)\`(?:(?:[ \\t]*\\n)?[ \\t]*(${MARKERS.flat().map(escape).join('|')}))?`,
  'gu',
);
const WITH_EXTENSION = /[^/]+\.[a-z0-9]+$/i;

/** A test path with extension and without placeholder (ac-toets/AC-1). @param {string} path */
export function validPath(path) {
  return !path.includes('<') && TEST_FILE.test(path) && WITH_EXTENSION.test(path);
}

/**
 * The paths of the `Test:` fields that count per own AC (AC-32): a valid path without a marker or with `(nieuw)`. The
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
      .filter(([, , mark]) => mark === undefined || canonical('pathMarker', mark) === '(nieuw)')
      .map(([, path = '']) => path);
    paths.set(ac, [...(paths.get(ac) ?? []), ...fields]);
  }
  return paths;
}

/** The index per tree, so that `dekkingVanSpec` reads the test files of the same tree once. */
/** @typedef {{ perFile: ReadonlyMap<string, ReadonlySet<string>>, all: ReadonlySet<string> }} Index the named ids per test file and in all of them */
/** @type {WeakMap<Boom, Index>} */
const INDEX = new WeakMap();

/** The ids with a prefix that each test file of the tree names as a whole word. @param {Boom} boom @returns {Index} */
function namedInTests(boom) {
  const known = INDEX.get(boom);
  if (known !== undefined) return known;
  const perFile = new Map(
    boom.files
      .filter((path) => TEST_FILE.test(path))
      .map((path) => [path, new Set([...(boom.read(path) ?? '').matchAll(NAMED)].map(([, id = '']) => id))]),
  );
  const index = { perFile, all: new Set([...perFile.values()].flatMap((ids) => [...ids])) };
  INDEX.set(boom, index);
  return index;
}

/**
 * The state of a spec from its owner status and a set of its live ACs: `gebouwd`, or `genoemd` for the rules that write
 * to the baseline (AC-22, AC-23).
 * @param {OwnerStatus | undefined} owner @param {readonly string[]} ids @param {readonly string[]} living
 * @returns {Coverage['stand']}
 */
export function stateOf(owner, ids, living) {
  if (owner !== 'goedgekeurd' || ids.length === 0) return 'niet';
  return ids.length === living.length ? 'gebouwd' : 'deels';
}

/**
 * The coverage of one spec against the index of the tree.
 * @param {{ file: string, text: string }} spec @param {Boom} boom @param {Index} index
 * @returns {Coverage}
 */
function coverageWith({ file, text }, boom, index) {
  const { name, namespace, own } = specNames(file, text);
  // An own AC is a list item `- **<naam of namespace>/AC-n**`; another prefix is a cross-reference.
  const ownAcs = [...acIds(text).all].flatMap((id) => {
    const [before = '', ac = ''] = id.split('/');
    return own.has(before) ? [ac] : [];
  });
  const lapsed = lapsedAcs({ file, text, own }, boom.files, boom.read);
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
 * The coverage of one spec; `boom` supplies the test files and the ADR directory.
 * @param {{ file: string, text: string }} spec @param {Boom} boom @returns {Coverage}
 */
export function coverageOfSpec(spec, boom) {
  return coverageWith(spec, boom, namedInTests(boom));
}

/**
 * The coverage of every spec file (`SPEC_BESTAND`) in the tree.
 * @param {Boom} boom @returns {Map<string, Coverage>}
 */
export function acCoverage(boom) {
  const index = namedInTests(boom);
  /** @type {Map<string, Coverage>} */
  const card = new Map();
  for (const file of boom.files) {
    if (!SPEC_FILE.test(file)) continue;
    const text = boom.read(file);
    if (text !== null) card.set(file, coverageWith({ file, text }, boom, index));
  }
  return card;
}
