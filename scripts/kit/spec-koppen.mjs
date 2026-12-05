// spec-koppen (docs/template/specs/spec-koppen.md, besluit eigenaar B2): een nieuwe of gewijzigde spec heeft elke kop van
// haar sjabloon, met inhoud; een kop die niet van toepassing is, blijft staan met "n.v.t. — reden". Draait in `docsKrimp`
// van check-docs (strikt, nooit in .kit/baseline.json).

import { eigenaarStatus, specNamen } from '../../rails/hooks/lib/ac-dekking.mjs';
import {
  BARE_NOT_APPLICABLE,
  bothNames,
  canonicalHeadingLine,
  headingPattern,
  selectDutch,
  templateValue,
} from '../../rails/hooks/lib/document-words.mjs';
import { acItems, nederlandseRids } from './ac-toets.mjs';

/** @typedef {{ key: string, message: string }} Violation */

// Both lists are selected by name from the concept `specHeading` of rails/hooks/lib/bilingual.mjs and stay the Dutch
// words in their own order; a heading is read in Dutch or English (spec english-conversion-expand/AC-10).

/** De `## `-koppen van `docs/specs/_template.md` en `scripts/kit/templates/spec.md.tmpl` (spec-koppen/AC-5). */
export const KOPPEN_VOL = selectDutch('specHeading', [
  'Doel',
  'Rollen en wie wat ziet',
  'Datawijzigingen (met grants)',
  'Routes en foutcodes',
  'Koppeling',
  'Kopieer de vorm van',
  'Hergebruik en UX',
  'Acceptatiecriteria',
  'Randgevallen',
  'Raakt ook',
  'Buiten scope',
  'Testplan',
  'Open vragen',
]);

/** De `## `-koppen van `docs/specs/_mini.md` (spec-koppen/AC-5). */
export const KOPPEN_MINI = selectDutch('specHeading', [
  'Doel',
  'Rollen en wie wat ziet',
  'Routes en foutcodes',
  'Kopieer de vorm van',
  'Acceptatiecriteria',
  'Hergebruik en UX',
  'Datawijzigingen (met grants)',
  'Open vragen',
]);

const KOPREGEL = /^## .*$/gm;

/**
 * De tekst onder `## <kop>` in het Nederlands of Engels (ge-escapet, verankerd: `## Doel en scope` is niet Doel) tot de
 * volgende `## `-kop, of undefined als de kop ontbreekt. @param {string} text @param {string} kop
 */
function inhoudOnder(text, kop) {
  const start = headingPattern(kop).exec(text);
  if (start === null) return undefined;
  const rest = text.slice(start.index + start[0].length);
  const einde = /^## /m.exec(rest);
  return einde === null ? rest : rest.slice(0, einde.index);
}

/**
 * De tekst zonder afgesloten HTML-commentaar (`<!-- … -->`); een niet-afgesloten `<!--` blijft staan. Met indexOf in plaats
 * van een regex-replace, zodat geen opnieuw samengestelde `<!--` overblijft (CodeQL js/incomplete-multi-character-sanitization).
 * @param {string} tekst
 */
function zonderCommentaar(tekst) {
  let uit = '';
  let vanaf = 0;
  let begin = tekst.indexOf('<!--');
  while (begin !== -1) {
    const einde = tekst.indexOf('-->', begin + 4);
    if (einde === -1) break;
    uit += tekst.slice(vanaf, begin);
    vanaf = einde + 3;
    begin = tekst.indexOf('<!--', vanaf);
  }
  return uit + tekst.slice(vanaf);
}

/** Leeg: alleen witruimte of HTML-commentaar, of "n.v.t." zonder reden (AC-2). @param {string} inhoud */
function isLeeg(inhoud) {
  const schoon = zonderCommentaar(inhoud).trim();
  return schoon === '' || BARE_NOT_APPLICABLE.test(schoon);
}

/**
 * De verzameling `## `-regels (zonder witruimte aan het eind), een speckop als Nederlandse kop (D2, AC-12) en elk R-id
 * in de Nederlandse vorm van zijn voorvoegsel (D26, AC-42). @param {string} text
 */
function kopset(text) {
  return new Set([...text.matchAll(KOPREGEL)].map(([regel]) => canonicalHeadingLine(nederlandseRids(regel.trimEnd()))));
}

/**
 * Nieuw of gewijzigd (AC-3): geen tekst op de merge-base, een eigen AC-item dat daar niet gelijk genormaliseerd voorkomt,
 * of een andere verzameling `## `-regels; bij een hernoeming tellen de namen van het oude en het nieuwe pad.
 * @param {{ file: string, text: string, oud: string | null, oudFile: string }} spec
 */
function gewijzigd({ file, text, oud, oudFile }) {
  if (oud === null) return true;
  // Bij een hernoeming tellen de namen van het oude én het nieuwe pad als eigen, in beide teksten.
  const eigen = new Set([...specNamen(oudFile, oud).eigen, ...specNamen(file, text).eigen]);
  const oudeItems = new Set(acItems(oud, eigen).map((item) => item.tekst));
  if (acItems(text, eigen).some((item) => !oudeItems.has(item.tekst))) return true;
  const [nu, toen] = [kopset(text), kopset(oud)];
  return nu.size !== toen.size || [...nu].some((regel) => !toen.has(regel));
}

/**
 * Overtredingen van één spec in de werkmap tegenover haar tekst op de merge-base (`oud`, null als ze daar niet bestond):
 * een ontbrekende kop (`docs:<spec>:kop-ontbreekt:<kop>`) of een lege kop (`docs:<spec>:kop-leeg:<kop>`), alleen als de spec
 * nieuw of gewijzigd is (spec-koppen/AC-1 t/m AC-3). `oudFile` is het pad op de merge-base bij een hernoeming (standaard `file`).
 * @param {{ file: string, text: string, oud: string | null, oudFile?: string }} spec
 * @returns {Violation[]}
 */
export function specKoppenViolations(spec) {
  const text = spec.text.replaceAll('\r\n', '\n');
  const oud = spec.oud?.replaceAll('\r\n', '\n') ?? null;
  const { file } = spec;
  const oudFile = spec.oudFile ?? file;
  if (eigenaarStatus(text) === 'vervallen' || !gewijzigd({ file, text, oud, oudFile })) return [];
  const koppen = templateValue(text) === 'mini' ? KOPPEN_MINI : KOPPEN_VOL;
  return [
    ...bothNames(file, text),
    ...koppen.flatMap((kop) => {
      const inhoud = inhoudOnder(text, kop);
      if (inhoud === undefined)
        return [
          {
            key: `docs:${file}:kop-ontbreekt:${kop}`,
            message: `${file}: de kop "## ${kop}" ontbreekt; een kop die niet van toepassing is, blijft staan met "n.v.t. — reden" (spec spec-koppen)`,
          },
        ];
      return isLeeg(inhoud)
        ? [
            {
              key: `docs:${file}:kop-leeg:${kop}`,
              message: `${file}: de kop "## ${kop}" is leeg of zegt alleen "n.v.t."; schrijf inhoud of "n.v.t. — reden" (spec spec-koppen)`,
            },
          ]
        : [];
    }),
  ];
}
