// Rule 20 of check-docs (lesson #940): a test change for an AC does not leave the AC text silently untrue.
// A new line `GEWIJZIGD (… <ns>/AC-n …)` in a test file, against the merge-base with origin/main, for an AC that was
// already built there (ADR 0104), means that the test for that AC changed (R-TEST-02). When the list item of that AC in
// the spec is then literally as on the base, the spec may promise something other than test and code (R-WORK-15). When
// the text still holds (only a test name or setup changed), the comment says so with `AC-tekst klopt`. Pure: no fs and
// no git; the trees come from scripts/kit/ac-dekking.mjs.
import { AC_NR, dekkingVanSpec, SPEC_BESTAND, specNamen, TESTBESTAND } from '../../rails/hooks/lib/ac-dekking.mjs';
import { escape } from '../../rails/hooks/lib/bilingual.mjs';
import { namesOf } from '../../rails/hooks/lib/document-words.mjs';
import { nederlandseWoorden } from './ac-toets.mjs';
import { isDutch, isEnglish } from './language-detector.mjs';

/** @typedef {import('../../rails/hooks/lib/ac-dekking.mjs').Boom} Boom */
/** @typedef {{ key: string, message: string }} Violation */

// The words come from rails/hooks/lib/bilingual.mjs (spec english-conversion-expand/AC-31).
export const [VRIJSTELLING, EXEMPTION] = namesOf('acTextHolds', 'AC-tekst klopt');
const [MARKER, MARKER_EN] = namesOf('testChangeMarker', 'GEWIJZIGD');
// An AC id with its prefix as a whole word (`AC_NR`, gebouwd-zonder-nummer/AC-30).
const ID = new RegExp(`(?<![\\w/.-])([\\w.-]+)\\/(${AC_NR})(?![\\w-])`, 'g');
const ONE_ID = new RegExp(ID.source);
// The English word is common, so it is a marker only as a whole word followed by parentheses with an AC id (decision D9).
const ENGLISH_MARKER = new RegExp(`(?<![\\p{L}\\p{N}_])${escape(MARKER_EN)}(?= \\(([^)\\n]*)\\))`, 'u');
// A continuation line of the same comment: `//`, `*`, `#` or `--` (pgTAP) after indentation, without a new GEWIJZIGD marker.
const VERVOLG = /^\s*(?:\/\/|\*|#|--)/;

/** The English marker of a line, or null. @param {string} regel */
function englishMarker(regel) {
  const match = ENGLISH_MARKER.exec(regel);
  return match !== null && ONE_ID.test(match[1] ?? '') ? match : null;
}

/** A line with the Dutch marker anywhere, or the English one as above. @param {string} regel */
function isMarker(regel) {
  return regel.includes(MARKER) || englishMarker(regel) !== null;
}

/** The trimmed marker line with the English marker written as `GEWIJZIGD`, the rest byte for byte (decision D2). @param {string} regel */
function canonicalKop(regel) {
  const match = regel.includes(MARKER) ? null : englishMarker(regel);
  const kop =
    match === null ? regel : `${regel.slice(0, match.index)}${MARKER}${regel.slice(match.index + MARKER_EN.length)}`;
  return kop.trim();
}

/** The lines with `GEWIJZIGD` or `CHANGED`, each with the continuation lines of the same comment. @param {string} tekst */
function markeringen(tekst) {
  const regels = tekst.replaceAll('\r\n', '\n').split('\n');
  return regels.flatMap((regel, index) => {
    if (!isMarker(regel)) return [];
    const blok = [regel];
    for (const volgende of regels.slice(index + 1)) {
      if (!VERVOLG.test(volgende) || isMarker(volgende)) break;
      blok.push(volgende);
    }
    return [{ kop: canonicalKop(regel), blok: blok.join('\n') }];
  });
}

/**
 * The parts of a marker block that a translation keeps: the text before the marker word, the sorted AC ids in the
 * parentheses, and the reason after them (the rest of the line and the continuation lines without their comment
 * marks); null when the line has no closing parenthesis.
 * @param {string} blok
 */
function markerParts(blok) {
  const [kop = '', ...vervolg] = blok.split('\n');
  const canonical = canonicalKop(kop);
  const at = canonical.indexOf(MARKER);
  const open = canonical.indexOf('(', at);
  const close = canonical.indexOf(')', open);
  if (at === -1 || open === -1 || close === -1) return null;
  const ids = [...canonical.slice(open, close + 1).matchAll(ID)].map(([, voor, ac]) => `${voor ?? ''}/${ac ?? ''}`);
  const reason = [canonical.slice(close + 1), ...vervolg.map((regel) => regel.replace(VERVOLG, ''))]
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
 * @param {string} basisBlok
 * @param {string} nuBlok
 */
function isTranslation(basisBlok, nuBlok) {
  const oud = markerParts(basisBlok);
  const nieuw = markerParts(nuBlok);
  return (
    oud !== null &&
    nieuw !== null &&
    oud.prefix === nieuw.prefix &&
    oud.ids !== '' &&
    oud.ids === nieuw.ids &&
    isDutch(oud.reason, []) &&
    isEnglish(nieuw.reason, [])
  );
}

/**
 * The base marker blocks a translated head marker may claim: every base marker whose line the head keeps unchanged is
 * reserved first (one-to-one), so a kept Dutch marker cannot also cover a new English one.
 * @param {{ kop: string, blok: string }[]} basisMarkeringen
 * @param {{ kop: string, blok: string }[]} nuMarkeringen
 */
function vertaalbaar(basisMarkeringen, nuMarkeringen) {
  const vrij = [...basisMarkeringen];
  for (const { kop } of nuMarkeringen) {
    const index = vrij.findIndex((markering) => markering.kop === kop);
    if (index !== -1) vrij.splice(index, 1);
  }
  return vrij.map((markering) => markering.blok);
}

/** All GEWIJZIGD headers in the test files of a tree, so a moved test file reports nothing new. @param {Boom} boom */
function koppenIn(boom) {
  return new Set(
    boom.bestanden
      .filter((pad) => TESTBESTAND.test(pad))
      .flatMap((pad) => markeringen(boom.lees(pad) ?? '').map((markering) => markering.kop)),
  );
}

/**
 * The list item of an AC: the line `- **<voor>/AC-n**` and the indented continuation lines, or null.
 * @param {string} tekst @param {string} id `<voor>/AC-n`
 */
export function acItem(tekst, id) {
  const regels = tekst.replaceAll('\r\n', '\n').split('\n');
  const start = regels.findIndex((regel) => regel.startsWith(`- **${id}**`));
  if (start === -1) return null;
  const einde = regels.findIndex((regel, index) => index > start && !/^\s+\S/.test(regel));
  return regels.slice(start, einde === -1 ? regels.length : einde).join('\n');
}

/**
 * The spec in the tree with this name or namespace as prefix, or undefined. @param {Boom} boom @param {string} voor
 * `namen` are the prefixes under which the list item of an own AC can stand (name and namespace).
 * @returns {{ file: string, naam: string, namen: string[] } | undefined}
 */
function specVan(boom, voor) {
  for (const file of boom.bestanden) {
    if (!SPEC_BESTAND.test(file)) continue;
    const { naam, namespace, eigen } = specNamen(file, boom.lees(file) ?? '');
    if (eigen.has(voor)) return { file, naam, namen: [naam, ...(namespace === undefined ? [] : [namespace])] };
  }
  return undefined;
}

/**
 * Rule 20: per AC with a new GEWIJZIGD line without `AC-tekst klopt`, whose list item in the spec equals the one on the
 * base and that was built on the base, one violation `docs:ac-tekst:<spec>:<AC-n>`. A spec or AC that did not exist or
 * was not built on the base does not count.
 * @param {{ basis: Boom, nu: Boom, hernoemd: Readonly<Record<string, string>> }} stand
 * @returns {Violation[]}
 */
export function acTekstViolations({ basis, nu, hernoemd }) {
  const oud = koppenIn(basis);
  /** @type {Map<string, { test: string, voor: string, ac: string }>} */
  const geraakt = new Map();
  for (const test of nu.bestanden.filter((pad) => TESTBESTAND.test(pad))) {
    const nuMarkeringen = markeringen(nu.lees(test) ?? '');
    const basisBlokken = vertaalbaar(markeringen(basis.lees(hernoemd[test] ?? test) ?? ''), nuMarkeringen);
    for (const { kop, blok } of nuMarkeringen) {
      if (oud.has(kop) || blok.includes(VRIJSTELLING) || blok.includes(EXEMPTION)) continue;
      // Each base marker covers one translation only (one-to-one).
      const vertaald = basisBlokken.findIndex((basisBlok) => isTranslation(basisBlok, blok));
      if (vertaald !== -1) {
        basisBlokken.splice(vertaald, 1);
        continue;
      }
      for (const [, voor = '', ac = ''] of kop.matchAll(ID)) geraakt.set(`${voor}/${ac}`, { test, voor, ac });
    }
  }
  return [...geraakt].flatMap(([id, { test, voor, ac }]) => {
    const spec = specVan(nu, voor);
    if (spec === undefined) return [];
    const oudPad = hernoemd[spec.file] ?? spec.file;
    const oudeTekst = basis.lees(oudPad) ?? '';
    // The list item can stand under the name or the namespace, just as the coverage counts both.
    const zoek = (/** @type {string} */ tekst) =>
      spec.namen.map((naam) => acItem(tekst, `${naam}/${ac}`)).find((gevonden) => gevonden !== null) ?? null;
    const item = zoek(nu.lees(spec.file) ?? '');
    const vorig = zoek(oudeTekst);
    // Equal with every English word in its Dutch form, so a relabel alone is no text change (decision D2, AC-31).
    if (item === null || vorig === null || nederlandseWoorden(item) !== nederlandseWoorden(vorig)) return [];
    // Only an AC that was already built on main: at the build a GEWIJZIGD line names the AC as reason, and the text holds.
    if (!dekkingVanSpec({ file: oudPad, text: oudeTekst }, basis).gebouwd.includes(ac)) return [];
    return [
      {
        key: `docs:ac-tekst:${spec.naam}:${ac}`,
        message: `${spec.file}: ${test} kreeg een nieuwe GEWIJZIGD-regel voor ${id}, maar de AC-tekst is gelijk aan die op main; is de tekst nog waar (de regel noemt het AC als reden, of alleen een testnaam veranderde), zet dan "${VRIJSTELLING}" in het commentaar, anders werk de AC bij (R-WORK-15, leerpunt #940)`,
      },
    ];
  });
}
