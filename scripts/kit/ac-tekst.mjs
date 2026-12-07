// Regel 20 van check-docs (leerpunt #940): een testwijziging voor een AC laat de AC-tekst niet ongemerkt onwaar staan.
// Een nieuwe regel `GEWIJZIGD (… <ns>/AC-n …)` in een testbestand, tegenover de merge-base met origin/main, voor een AC
// dat daar al gebouwd was (ADR 0104), betekent dat de test voor dat AC veranderde (R-TEST-02). Staat het lijstitem van dat AC in de spec dan letterlijk zoals op de basis, dan
// belooft de spec mogelijk iets anders dan test en code (R-WORK-15). Klopt de tekst nog (alleen een testnaam of opzet
// veranderde), dan zegt het commentaar dat met `AC-tekst klopt`. Puur: geen fs en geen git; de bomen komen uit
// scripts/kit/ac-dekking.mjs.
import { dekkingVanSpec, SPEC_BESTAND, specNamen, TESTBESTAND } from '../../rails/hooks/lib/ac-dekking.mjs';
import { escape } from '../../rails/hooks/lib/bilingual.mjs';
import { namesOf } from '../../rails/hooks/lib/document-words.mjs';
import { nederlandseWoorden } from './ac-toets.mjs';
import { isDutch, isEnglish } from './language-detector.mjs';

/** @typedef {import('../../rails/hooks/lib/ac-dekking.mjs').Boom} Boom */
/** @typedef {{ key: string, message: string }} Violation */

// The words come from rails/hooks/lib/bilingual.mjs (spec english-conversion-expand/AC-31).
export const [VRIJSTELLING, EXEMPTION] = namesOf('acTextHolds', 'AC-tekst klopt');
const [MARKER, MARKER_EN] = namesOf('testChangeMarker', 'GEWIJZIGD');
const ID = /(?<![\w/.-])([\w.-]+)\/(AC-\d+)(?![\w-])/g;
const ONE_ID = new RegExp(ID.source);
// The English word is common, so it is a marker only as a whole word followed by parentheses with an AC id (decision D9).
const ENGLISH_MARKER = new RegExp(`(?<![\\p{L}\\p{N}_])${escape(MARKER_EN)}(?= \\(([^)\\n]*)\\))`, 'u');
// Een vervolgregel van hetzelfde commentaar: `//`, `*`, `#` of `--` (pgTAP) na inspringing, zonder nieuwe GEWIJZIGD-markering.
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

/** De regels met `GEWIJZIGD` of `CHANGED`, elk met de vervolgregels van hetzelfde commentaar. @param {string} tekst */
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

/** Alle GEWIJZIGD-koppen in de testbestanden van een boom, zodat een verhuisd testbestand niets nieuws meldt. @param {Boom} boom */
function koppenIn(boom) {
  return new Set(
    boom.bestanden
      .filter((pad) => TESTBESTAND.test(pad))
      .flatMap((pad) => markeringen(boom.lees(pad) ?? '').map((markering) => markering.kop)),
  );
}

/**
 * Het lijstitem van een AC: de regel `- **<voor>/AC-n**` en de ingesprongen vervolgregels, of null.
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
 * De spec in de boom met deze naam of namespace als voorvoegsel, of undefined. @param {Boom} boom @param {string} voor
 * `namen` zijn de voorvoegsels waaronder het lijstitem van een eigen AC kan staan (naam en namespace).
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
 * Regel 20: per AC met een nieuwe GEWIJZIGD-regel zonder `AC-tekst klopt`, waarvan het lijstitem in de spec gelijk is aan
 * dat op de basis en dat op de basis gebouwd was, één overtreding `docs:ac-tekst:<spec>:<AC-n>`. Een spec of AC die op de
 * basis niet bestond of niet gebouwd was, telt niet.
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
    // Het lijstitem kan onder de naam of de namespace staan, net als de dekking beide telt.
    const zoek = (/** @type {string} */ tekst) =>
      spec.namen.map((naam) => acItem(tekst, `${naam}/${ac}`)).find((gevonden) => gevonden !== null) ?? null;
    const item = zoek(nu.lees(spec.file) ?? '');
    const vorig = zoek(oudeTekst);
    // Equal with every English word in its Dutch form, so a relabel alone is no text change (decision D2, AC-31).
    if (item === null || vorig === null || nederlandseWoorden(item) !== nederlandseWoorden(vorig)) return [];
    // Alleen een AC dat op main al gebouwd was: bij de bouw noemt een GEWIJZIGD-regel het AC als reden, en klopt de tekst al.
    if (!dekkingVanSpec({ file: oudPad, text: oudeTekst }, basis).gebouwd.includes(ac)) return [];
    return [
      {
        key: `docs:ac-tekst:${spec.naam}:${ac}`,
        message: `${spec.file}: ${test} kreeg een nieuwe GEWIJZIGD-regel voor ${id}, maar de AC-tekst is gelijk aan die op main; is de tekst nog waar (de regel noemt het AC als reden, of alleen een testnaam veranderde), zet dan "${VRIJSTELLING}" in het commentaar, anders werk de AC bij (R-WORK-15, leerpunt #940)`,
      },
    ];
  });
}
