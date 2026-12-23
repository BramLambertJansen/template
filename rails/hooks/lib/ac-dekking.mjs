// The AC coverage of specs (ADR 0104, spec gebouwd-zonder-nummer): whether a spec is built follows from the tree. An AC is
// built when a test file from its own `Test:` field (without a valid path there: any test file, AC-31, AC-32) names
// `<namespace>/AC-n` or `<specnaam>/AC-n` as a whole word; a `goedgekeurde` spec is built when every live own AC is,
// otherwise partly (OV-9: without a live AC `niet`). Pure: no fs, no git and nothing from scripts/kit, so that the role
// gate loads this without a git layer (the git layer is in scripts/kit/ac-dekking.mjs).
import path from 'node:path';
import { alternation, canonical, conceptOf, escape, longestFirst, readWords } from './bilingual.mjs';
import { AC_NR, acVolgorde } from './ac-id.mjs';
import { acIds } from './document-state.mjs';

export { AC_NR } from './ac-id.mjs';

/** @typedef {{ bestanden: readonly string[], lees: (pad: string) => string | null }} Boom */
/** @typedef {'voorstel' | 'goedgekeurd' | 'vervallen'} Eigenaarstatus */
/**
 * `gebouwd`, `genoemd` and `levend` are AC ids (`AC-n`, `AC-nb`: AC-30) in natural order: `gebouwd` the live ACs that a
 * test file that counts for them names, `genoemd` those that any test file names (AC-31); `vervallen` the own withdrawn
 * ACs (AC-5).
 * @typedef {{ eigenaar: Eigenaarstatus | undefined, stand: 'niet' | 'deels' | 'gebouwd', gebouwd: string[], genoemd: string[], levend: string[], vervallen: string[] }} Dekking
 */

// Test paths from .claude/gates.json (`testpaden`): `*.test.*`, `*.spec.*`, `db/tests/**`, `e2e/**`, `test/**`.
export const TESTBESTAND = /(?:^|\/)[^/]+\.(?:test|spec)\.[^/]+$|^(?:db\/tests|e2e|test)\//;
// Specs in docs/specs/ and docs/template/specs/ (framework §10); `_template.md` and the like do not count.
export const SPEC_BESTAND = /^docs\/(?:template\/)?specs\/[^_/][^/]*\.md$/;
// The ADR status line in Dutch or English (spec english-conversion-expand/AC-8); group 1 is the raw status, with the
// mandatory number after `vervangen door` or `superseded by`. `adrStatus` gives the canonical Dutch form (decision D2).
const ADR_WOORDEN = readWords('adrStatus').map((woord) =>
  canonical('adrStatus', woord) === 'vervangen door' ? `${escape(woord)} \\d{4}` : escape(woord),
);
export const ADR_STATUS = new RegExp(`^Status:\\s*(${ADR_WOORDEN.join('|')})\\b`, 'm');
// An AC id as a whole word, with an optional prefix `<naam>/` (group 1); group 2 is the id (`AC_NR`, AC-30).
export const AC_ID = new RegExp(`(?<![\\w/-])(?:([\\w.-]+)\\/)?(${AC_NR})(?![\\w-])`, 'g');

// The spec status line in Dutch or English plus the legacy `gebouwd`; group 1 is the raw word (AC-8). `eigenaarStatus`
// gives the canonical Dutch status.
export const SPEC_STATUS = new RegExp(
  `^status:\\s*(${longestFirst([...readWords('specStatus'), 'gebouwd']).map(escape).join('|')})\\b`,
  'm',
);
// `built` is no owner status but is refused as `gebouwd` is (spec english-conversion-expand/AC-6, decision D7).
const GEBOUWD_REGEL = /^status:[ \t]*(?:gebouwd|built)\b[^\n]*$/m;
// An id with a prefix as a whole word in a test file, as `heelWoord` checks it: the index of one test text.
const GENOEMD = new RegExp(`(?<![\\w/.-])([\\w.-]+\\/${AC_NR})(?![\\w-])`, 'g');

/**
 * Regex that finds `naam` as a whole word: no word character, `/`, `.` or `-` before it (so not in `andere/mijn/AC-1` or
 * `x.mijn/AC-1`), no word character or `-` after it. @param {string} naam
 */
export function heelWoord(naam) {
  return new RegExp(`(?<![\\w/.-])${naam.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`);
}

/**
 * Is `ac` of this spec covered by the text of one test file?
 * @param {string} tekst @param {{ naam: string, namespace: string | undefined }} spec @param {string} ac
 */
export function dekt(tekst, spec, ac) {
  const namen = [spec.naam, ...(spec.namespace === undefined ? [] : [spec.namespace])];
  return namen.some((naam) => heelWoord(`${naam}/${ac}`).test(tekst));
}

// A withdrawn AC (ADR 0095 point 6): `- **<ns>/AC-n** — Vervallen door ADR <nummer> … Was: …`, right after the dash.
// `Withdrawn by ADR` reads as `Vervallen door ADR` (spec english-conversion-expand/AC-11).
const VERVALLEN_AC = new RegExp(
  `^- \\*\\*([a-z0-9][\\w.-]*)\\/(${AC_NR})\\*\\* — ${alternation('acWithdrawal')} (\\d{4})\\b`,
  'gm',
);

/**
 * The own AC ids (`AC-n`) withdrawn by an ADR that is in the ADR directory next to the spec directory
 * (`docs/template/adr/` for `docs/template/specs/`, otherwise `docs/adr/`) and is `geaccepteerd` (gebouwd-zonder-nummer/AC-5).
 * @param {{ file: string, text: string, eigen: ReadonlySet<string | undefined> }} spec
 * @param {readonly string[]} files @param {(file: string) => string | null} read
 * @returns {Set<string>}
 */
export function vervallenAcs({ file, text, eigen }, files, read) {
  const map = file.startsWith('docs/template/specs/') ? 'docs/template/adr/' : 'docs/adr/';
  const geaccepteerd = (/** @type {string} */ nummer) =>
    files.some(
      (adr) =>
        adr.startsWith(`${map}${nummer}-`) &&
        !adr.slice(map.length).includes('/') &&
        adr.endsWith('.md') &&
        adrStatus(read(adr) ?? '') === 'geaccepteerd',
    );
  return new Set(
    [...text.replaceAll('\r\n', '\n').matchAll(VERVALLEN_AC)]
      .filter(([, naam, , nummer = '']) => eigen.has(naam) && geaccepteerd(nummer))
      .map(([, , id = '']) => id),
  );
}

/**
 * The owner status of a spec; an old `status: gebouwd` (with any comment) counts as `goedgekeurd` (AC-17).
 * @param {string} text @returns {Eigenaarstatus | undefined}
 */
export function eigenaarStatus(text) {
  const ruw = SPEC_STATUS.exec(text)?.[1];
  const status = ruw === 'gebouwd' ? ruw : canonical('specStatus', ruw ?? '');
  if (status === 'gebouwd' || status === 'goedgekeurd') return 'goedgekeurd';
  return status === 'voorstel' || status === 'vervallen' ? status : undefined;
}

/**
 * The canonical Dutch status of an ADR (`geaccepteerd`, `vervangen door 0012`, …) from its Dutch or English status line,
 * or undefined (spec english-conversion-expand/AC-8, decision D2).
 * @param {string} text @returns {string | undefined}
 */
export function adrStatus(text) {
  const ruw = ADR_STATUS.exec(text)?.[1];
  if (ruw === undefined) return undefined;
  const nummer = / (\d{4})$/.exec(ruw)?.[1];
  const woord = canonical('adrStatus', nummer === undefined ? ruw : ruw.slice(0, -5));
  if (woord === undefined) return undefined;
  return nummer === undefined ? woord : `${woord} ${nummer}`;
}

/** The literal status line if it starts with `status: gebouwd`, otherwise null. @param {string} text */
export function gebouwdRegel(text) {
  return GEBOUWD_REGEL.exec(text.replaceAll('\r\n', '\n'))?.[0] ?? null;
}

/** Name and namespace of a spec, and the prefixes of its own ACs. @param {string} file @param {string} text */
export function specNamen(file, text) {
  const naam = path.posix.basename(file, '.md');
  const namespace = /^namespace:\s*(\S+)\s*$/m.exec(text)?.[1];
  return { naam, namespace, eigen: new Set([naam, namespace]) };
}

/** Unique ids in natural order (AC-5, AC-5b, AC-10; AC-30). @param {readonly string[]} ids */
const oplopend = (ids) => [...new Set(ids)].sort(acVolgorde);

// An AC item: `- **<ns>/AC-n**` (`AC_NR`, gebouwd-zonder-nummer/AC-30) in column 0 plus the continuation lines up to a
// line that starts with `-` or `#` or is empty; rule 14 of check-docs.mjs and ac-toets.mjs read it too.
export const AC_ITEM = new RegExp(
  `^- \\*\\*([a-z0-9][\\w.-]*)\\/(${AC_NR})\\*\\*[^\\n]*(?:\\n(?![-#]|[ \\t]*$)[^\\n]*)*`,
  'gm',
);
// The words come from ./bilingual.mjs in Dutch and English (spec english-conversion-expand/AC-10, AC-12).
// The markers of rule 14 do not count as a change (owner decision 2026-11-19); `(nog niet gebouwd)` is no marker of
// rule 14 and stays.
export const MERKTEKENS = conceptOf('pathMarker').pairs.filter(([nl]) => nl !== '(nog niet gebouwd)');
// Not directly after a backtick: `` `Toets:` `` as code in the text is no field and may not swallow the real field. The
// English `Test:` is a common word, so it also needs no letter before it (decision D9).
export const LABEL = `(?:${conceptOf('testField')
  .pairs.map(([nl, en]) => `(?<!\`)${escape(nl)}|(?<![\`\\p{L}\\p{N}_])${escape(en)}`)
  .join('|')})`;
// A `Toets:` path with the marker after it: after whitespace with at most one line break, like rule 14 (ac-toets/AC-7).
export const TOETS_MET_MERKTEKEN = new RegExp(
  `${LABEL}\\s+\`([^\`\\n]*)\`(?:(?:[ \\t]*\\n)?[ \\t]*(${MERKTEKENS.flat().map(escape).join('|')}))?`,
  'gu',
);
const MET_EXTENSIE = /[^/]+\.[a-z0-9]+$/i;

/** A test path with extension and without placeholder (ac-toets/AC-1). @param {string} pad */
export function geldigPad(pad) {
  return !pad.includes('<') && TESTBESTAND.test(pad) && MET_EXTENSIE.test(pad);
}

/**
 * The paths of the `Test:` fields that count per own AC (AC-32): a valid path without a marker or with `(nieuw)`. The
 * fields of two items with the same id add up. An AC whose valid paths are all marked withdrawn or example has an empty
 * entry; an AC without any valid path has no entry.
 * @param {string} text @param {ReadonlySet<string | undefined>} eigen @returns {Map<string, string[]>}
 */
function toetsPaden(text, eigen) {
  /** @type {Map<string, string[]>} */
  const paden = new Map();
  for (const [item, voor, ac = ''] of text.replaceAll('\r\n', '\n').matchAll(AC_ITEM)) {
    if (!eigen.has(voor)) continue;
    const geldig = [...item.matchAll(TOETS_MET_MERKTEKEN)].filter(([, pad = '']) => geldigPad(pad));
    if (geldig.length === 0) continue;
    const velden = geldig
      .filter(([, , merk]) => merk === undefined || canonical('pathMarker', merk) === '(nieuw)')
      .map(([, pad = '']) => pad);
    paden.set(ac, [...(paden.get(ac) ?? []), ...velden]);
  }
  return paden;
}

/** The index per tree, so that `dekkingVanSpec` reads the test files of the same tree once. */
/** @typedef {{ perBestand: ReadonlyMap<string, ReadonlySet<string>>, alle: ReadonlySet<string> }} Index the named ids per test file and in all of them */
/** @type {WeakMap<Boom, Index>} */
const INDEX = new WeakMap();

/** The ids with a prefix that each test file of the tree names as a whole word. @param {Boom} boom @returns {Index} */
function genoemdInTests(boom) {
  const bekend = INDEX.get(boom);
  if (bekend !== undefined) return bekend;
  const perBestand = new Map(
    boom.bestanden
      .filter((pad) => TESTBESTAND.test(pad))
      .map((pad) => [pad, new Set([...(boom.lees(pad) ?? '').matchAll(GENOEMD)].map(([, id = '']) => id))]),
  );
  const index = { perBestand, alle: new Set([...perBestand.values()].flatMap((ids) => [...ids])) };
  INDEX.set(boom, index);
  return index;
}

/**
 * The state of a spec from its owner status and a set of its live ACs: `gebouwd`, or `genoemd` for the rules that write
 * to the baseline (AC-22, AC-23).
 * @param {Eigenaarstatus | undefined} eigenaar @param {readonly string[]} ids @param {readonly string[]} levend
 * @returns {Dekking['stand']}
 */
export function standVan(eigenaar, ids, levend) {
  if (eigenaar !== 'goedgekeurd' || ids.length === 0) return 'niet';
  return ids.length === levend.length ? 'gebouwd' : 'deels';
}

/**
 * The coverage of one spec against the index of the tree.
 * @param {{ file: string, text: string }} spec @param {Boom} boom @param {Index} index
 * @returns {Dekking}
 */
function dekkingMet({ file, text }, boom, index) {
  const { naam, namespace, eigen } = specNamen(file, text);
  // An own AC is a list item `- **<naam of namespace>/AC-n**`; another prefix is a cross-reference.
  const eigenAcs = [...acIds(text).alle].flatMap((id) => {
    const [voor = '', ac = ''] = id.split('/');
    return eigen.has(voor) ? [ac] : [];
  });
  const vervallen = vervallenAcs({ file, text, eigen }, boom.bestanden, boom.lees);
  const levend = oplopend(eigenAcs.filter((ac) => !vervallen.has(ac)));
  const namen = [naam, ...(namespace === undefined ? [] : [namespace])];
  const velden = toetsPaden(text, eigen);
  const noemt = (/** @type {ReadonlySet<string> | undefined} */ ids, /** @type {string} */ ac) =>
    ids !== undefined && namen.some((voor) => ids.has(`${voor}/${ac}`));
  const genoemd = levend.filter((ac) => noemt(index.alle, ac));
  const gebouwd = genoemd.filter((ac) => {
    const paden = velden.get(ac);
    return paden === undefined || paden.some((pad) => noemt(index.perBestand.get(pad), ac));
  });
  const eigenaar = eigenaarStatus(text);
  const stand = standVan(eigenaar, gebouwd, levend);
  return { eigenaar, stand, gebouwd, genoemd, levend, vervallen: oplopend([...vervallen]) };
}

/**
 * The coverage of one spec; `boom` supplies the test files and the ADR directory.
 * @param {{ file: string, text: string }} spec @param {Boom} boom @returns {Dekking}
 */
export function dekkingVanSpec(spec, boom) {
  return dekkingMet(spec, boom, genoemdInTests(boom));
}

/**
 * The coverage of every spec file (`SPEC_BESTAND`) in the tree.
 * @param {Boom} boom @returns {Map<string, Dekking>}
 */
export function acDekking(boom) {
  const index = genoemdInTests(boom);
  /** @type {Map<string, Dekking>} */
  const kaart = new Map();
  for (const file of boom.bestanden) {
    if (!SPEC_BESTAND.test(file)) continue;
    const text = boom.lees(file);
    if (text !== null) kaart.set(file, dekkingMet({ file, text }, boom, index));
  }
  return kaart;
}
