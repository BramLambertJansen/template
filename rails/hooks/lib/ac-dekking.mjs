// The AC coverage of specs (ADR 0104, spec gebouwd-zonder-nummer): whether a spec is built follows from the tree. An AC is
// built when a test file names `<namespace>/AC-n` or `<specnaam>/AC-n` as a whole word; a `goedgekeurde` spec is built
// when every live own AC is, otherwise partly (OV-9: without a live AC `niet`). Pure: no fs, no git and nothing from
// scripts/kit, so that the role gate loads this without a git layer (the git layer is in scripts/kit/ac-dekking.mjs).
import path from 'node:path';
import { alternation, canonical, escape, longestFirst, readWords } from './bilingual.mjs';
import { AC_NR, acVolgorde } from './ac-id.mjs';
import { acIds } from './document-state.mjs';

export { AC_NR } from './ac-id.mjs';

/** @typedef {{ bestanden: readonly string[], lees: (pad: string) => string | null }} Boom */
/** @typedef {'voorstel' | 'goedgekeurd' | 'vervallen'} Eigenaarstatus */
/**
 * `gebouwd` and `levend` are AC ids (`AC-n`, `AC-nb`: AC-30) in natural order; `vervallen` the own withdrawn ACs (AC-5).
 * @typedef {{ eigenaar: Eigenaarstatus | undefined, stand: 'niet' | 'deels' | 'gebouwd', gebouwd: string[], levend: string[], vervallen: string[] }} Dekking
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

/** The index per tree, so that `dekkingVanSpec` reads the test files of the same tree once. */
/** @type {WeakMap<Boom, ReadonlySet<string>>} */
const INDEX = new WeakMap();

/** All ids with a prefix that the test files of the tree name as a whole word. @param {Boom} boom */
function genoemdInTests(boom) {
  const bekend = INDEX.get(boom);
  if (bekend !== undefined) return bekend;
  /** @type {Set<string>} */
  const genoemd = new Set();
  for (const pad of boom.bestanden) {
    if (!TESTBESTAND.test(pad)) continue;
    for (const [, id = ''] of (boom.lees(pad) ?? '').matchAll(GENOEMD)) genoemd.add(id);
  }
  INDEX.set(boom, genoemd);
  return genoemd;
}

/**
 * The coverage of one spec against an already indexed set of named ids.
 * @param {{ file: string, text: string }} spec @param {Boom} boom @param {ReadonlySet<string>} genoemd
 * @returns {Dekking}
 */
function dekkingMet({ file, text }, boom, genoemd) {
  const { naam, namespace, eigen } = specNamen(file, text);
  // An own AC is a list item `- **<naam of namespace>/AC-n**`; another prefix is a cross-reference.
  const eigenAcs = [...acIds(text).alle].flatMap((id) => {
    const [voor = '', ac = ''] = id.split('/');
    return eigen.has(voor) ? [ac] : [];
  });
  const vervallen = vervallenAcs({ file, text, eigen }, boom.bestanden, boom.lees);
  const levend = oplopend(eigenAcs.filter((ac) => !vervallen.has(ac)));
  const namen = [naam, ...(namespace === undefined ? [] : [namespace])];
  const gebouwd = levend.filter((ac) => namen.some((voor) => genoemd.has(`${voor}/${ac}`)));
  const eigenaar = eigenaarStatus(text);
  const vol = levend.length > 0 && gebouwd.length === levend.length;
  /** @type {Dekking['stand']} */
  const stand = eigenaar !== 'goedgekeurd' || gebouwd.length === 0 ? 'niet' : vol ? 'gebouwd' : 'deels';
  return { eigenaar, stand, gebouwd, levend, vervallen: oplopend([...vervallen]) };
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
  const genoemd = genoemdInTests(boom);
  /** @type {Map<string, Dekking>} */
  const kaart = new Map();
  for (const file of boom.bestanden) {
    if (!SPEC_BESTAND.test(file)) continue;
    const text = boom.lees(file);
    if (text !== null) kaart.set(file, dekkingMet({ file, text }, boom, genoemd));
  }
  return kaart;
}
