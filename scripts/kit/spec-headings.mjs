// spec-koppen (docs/template/specs/spec-koppen.md, owner decision B2): a new or changed spec has every heading of its
// template, with content; a heading that does not apply stays with "n/a — reason". Runs in `docsShrink` of check-docs
// (strict, never in .kit/baseline.json).

import { ownerStatus, specNames } from '../../rails/hooks/lib/ac-coverage.mjs';
import {
  BARE_NOT_APPLICABLE,
  bothNames,
  canonicalHeadingLine,
  headingPattern,
  selectDutch,
  templateValue,
} from '../../rails/hooks/lib/document-words.mjs';
import { acItems, dutchRids } from './ac-check.mjs';

/** @typedef {{ key: string, message: string }} Violation */

// Both lists are selected by name from the concept `specHeading` of rails/hooks/lib/bilingual.mjs and stay the Dutch
// words in their own order; a heading is read in Dutch or English (spec english-conversion-expand/AC-10).

/** The `## ` headings of `docs/specs/_template.md` and `scripts/kit/templates/spec.md.tmpl` (spec-koppen/AC-5). */
export const HEADINGS_FULL = selectDutch('specHeading', [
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
export const HEADINGS_MINI = selectDutch('specHeading', [
  'Doel',
  'Rollen en wie wat ziet',
  'Routes en foutcodes',
  'Kopieer de vorm van',
  'Acceptatiecriteria',
  'Hergebruik en UX',
  'Datawijzigingen (met grants)',
  'Open vragen',
]);

const HEADER_LINE = /^## .*$/gm;

/**
 * The text under `## <kop>` in Dutch or English (escaped, anchored: `## Doel en scope` is not Doel) up to the next
 * `## ` heading, or undefined when the heading is missing. @param {string} text @param {string} heading
 */
function contentUnder(text, heading) {
  const start = headingPattern(heading).exec(text);
  if (start === null) return undefined;
  const rest = text.slice(start.index + start[0].length);
  const end = /^## /m.exec(rest);
  return end === null ? rest : rest.slice(0, end.index);
}

/**
 * The text without closed HTML comments (`<!-- … -->`); an unclosed `<!--` stays. With indexOf instead of a regex
 * replace, so that no reassembled `<!--` is left (CodeQL js/incomplete-multi-character-sanitization).
 * @param {string} text
 */
function withoutComment(text) {
  let out = '';
  let from = 0;
  let begin = text.indexOf('<!--');
  while (begin !== -1) {
    const end = text.indexOf('-->', begin + 4);
    if (end === -1) break;
    out += text.slice(from, begin);
    from = end + 3;
    begin = text.indexOf('<!--', from);
  }
  return out + text.slice(from);
}

/** Empty: only whitespace or HTML comments, or "n/a" without a reason (AC-2). @param {string} content */
function isEmpty(content) {
  const clean = withoutComment(content).trim();
  return clean === '' || BARE_NOT_APPLICABLE.test(clean);
}

/**
 * The set of `## ` lines (without trailing whitespace), a spec heading as its Dutch heading (D2, AC-12) and every R-id
 * in the Dutch form of its prefix (D26, AC-42). @param {string} text
 */
function headingSet(text) {
  return new Set([...text.matchAll(HEADER_LINE)].map(([line]) => canonicalHeadingLine(dutchRids(line.trimEnd()))));
}

/**
 * New or changed (AC-3): no text on the merge-base, an own AC item that does not occur there equal after normalization,
 * or another set of `## ` lines; on a rename the names of the old and the new path count.
 * @param {{ file: string, text: string, old: string | null, oldFile: string }} spec
 */
function changed({ file, text, old, oldFile }) {
  if (old === null) return true;
  // On a rename the names of the old and the new path count as own, in both texts.
  const own = new Set([...specNames(oldFile, old).own, ...specNames(file, text).own]);
  const oldItems = new Set(acItems(old, own).map((item) => item.text));
  if (acItems(text, own).some((item) => !oldItems.has(item.text))) return true;
  const [now, previous] = [headingSet(text), headingSet(old)];
  return now.size !== previous.size || [...now].some((line) => !previous.has(line));
}

/**
 * Violations of one spec in the worktree against its text on the merge-base (`old`, null when it did not exist there):
 * a missing heading (`docs:<spec>:kop-ontbreekt:<kop>`) or an empty heading (`docs:<spec>:kop-leeg:<kop>`), only when the
 * spec is new or changed (spec-koppen/AC-1 to AC-3). `oldFile` is the path on the merge-base on a rename (default `file`).
 * @param {{ file: string, text: string, old: string | null, oldFile?: string }} spec
 * @returns {Violation[]}
 */
export function specHeadingsViolations(spec) {
  const text = spec.text.replaceAll('\r\n', '\n');
  const old = spec.old?.replaceAll('\r\n', '\n') ?? null;
  const { file } = spec;
  const oldFile = spec.oldFile ?? file;
  if (ownerStatus(text) === 'vervallen' || !changed({ file, text, old, oldFile })) return [];
  const headings = templateValue(text) === 'mini' ? HEADINGS_MINI : HEADINGS_FULL;
  return [
    ...bothNames(file, text),
    ...headings.flatMap((heading) => {
      const content = contentUnder(text, heading);
      if (content === undefined)
        return [
          {
            key: `docs:${file}:kop-ontbreekt:${heading}`,
            message: `${file}: the heading "## ${heading}" is missing; a heading that does not apply stays with "n/a — reason" (spec spec-koppen)`,
          },
        ];
      return isEmpty(content)
        ? [
            {
              key: `docs:${file}:kop-leeg:${heading}`,
              message: `${file}: the heading "## ${heading}" is empty or says only "n/a"; write content or "n/a — reason" (spec spec-koppen)`,
            },
          ]
        : [];
    }),
  ];
}
