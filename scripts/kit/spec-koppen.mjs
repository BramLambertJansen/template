// spec-koppen (docs/template/specs/spec-koppen.md, owner decision B2): a new or changed spec has every heading of its
// template, with content; a heading that does not apply stays with "n.v.t. — reden". Runs in `docsKrimp` of check-docs
// (strict, never in .kit/baseline.json).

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

/** The `## ` headings of `docs/specs/_template.md` and `scripts/kit/templates/spec.md.tmpl` (spec-koppen/AC-5). */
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

/** The `## ` headings of `docs/specs/_mini.md` (spec-koppen/AC-5). */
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
 * The text under `## <kop>` in Dutch or English (escaped, anchored: `## Doel en scope` is not Doel) up to the next
 * `## ` heading, or undefined when the heading is missing. @param {string} text @param {string} kop
 */
function inhoudOnder(text, kop) {
  const start = headingPattern(kop).exec(text);
  if (start === null) return undefined;
  const rest = text.slice(start.index + start[0].length);
  const einde = /^## /m.exec(rest);
  return einde === null ? rest : rest.slice(0, einde.index);
}

/**
 * The text without closed HTML comments (`<!-- … -->`); an unclosed `<!--` stays. With indexOf instead of a regex
 * replace, so that no reassembled `<!--` is left (CodeQL js/incomplete-multi-character-sanitization).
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

/** Empty: only whitespace or HTML comments, or "n.v.t." without a reason (AC-2). @param {string} inhoud */
function isLeeg(inhoud) {
  const schoon = zonderCommentaar(inhoud).trim();
  return schoon === '' || BARE_NOT_APPLICABLE.test(schoon);
}

/**
 * The set of `## ` lines (without trailing whitespace), a spec heading as its Dutch heading (D2, AC-12) and every R-id
 * in the Dutch form of its prefix (D26, AC-42). @param {string} text
 */
function kopset(text) {
  return new Set([...text.matchAll(KOPREGEL)].map(([regel]) => canonicalHeadingLine(nederlandseRids(regel.trimEnd()))));
}

/**
 * New or changed (AC-3): no text on the merge-base, an own AC item that does not occur there equal after normalization,
 * or another set of `## ` lines; on a rename the names of the old and the new path count.
 * @param {{ file: string, text: string, oud: string | null, oudFile: string }} spec
 */
function gewijzigd({ file, text, oud, oudFile }) {
  if (oud === null) return true;
  // On a rename the names of the old and the new path count as own, in both texts.
  const eigen = new Set([...specNamen(oudFile, oud).eigen, ...specNamen(file, text).eigen]);
  const oudeItems = new Set(acItems(oud, eigen).map((item) => item.tekst));
  if (acItems(text, eigen).some((item) => !oudeItems.has(item.tekst))) return true;
  const [nu, toen] = [kopset(text), kopset(oud)];
  return nu.size !== toen.size || [...nu].some((regel) => !toen.has(regel));
}

/**
 * Violations of one spec in the worktree against its text on the merge-base (`oud`, null when it did not exist there):
 * a missing heading (`docs:<spec>:kop-ontbreekt:<kop>`) or an empty heading (`docs:<spec>:kop-leeg:<kop>`), only when the
 * spec is new or changed (spec-koppen/AC-1 to AC-3). `oudFile` is the path on the merge-base on a rename (default `file`).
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
