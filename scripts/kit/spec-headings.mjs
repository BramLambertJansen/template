// spec-koppen (docs/template/specs/spec-koppen.md, owner decision B2): a new or changed spec has every heading of its
// template, with content; a heading that does not apply stays with "n/a — reason". Runs in `docsShrink` of check-docs
// (strict, never in .kit/baseline.json).

import { ownerStatus, specNames } from '../../rails/hooks/lib/ac-coverage.mjs';
import { BARE_NOT_APPLICABLE, headingPattern, templateValue } from '../../rails/hooks/lib/document-words.mjs';
import { selectWords } from '../../rails/hooks/lib/parsed-words.mjs';
import { acItems } from './ac-check.mjs';

/** @typedef {{ key: string, message: string }} Violation */

// Both lists are selected by name from the concept `specHeading` of rails/hooks/lib/parsed-words.mjs, in their own order.

/** The `## ` headings of `docs/specs/_template.md` and `scripts/kit/templates/spec.md.tmpl` (spec-koppen/AC-5). */
export const HEADINGS_FULL = selectWords('specHeading', [
  'Goal',
  'Roles and who sees what',
  'Data changes (with grants)',
  'Routes and error codes',
  'Integration',
  'Copy the shape of',
  'Reuse and UX',
  'Acceptance criteria',
  'Edge cases',
  'Also affects',
  'Out of scope',
  'Test plan',
  'Open questions',
]);

/** The `## ` headings of `docs/specs/_mini.md` (spec-koppen/AC-5). */
export const HEADINGS_MINI = selectWords('specHeading', [
  'Goal',
  'Roles and who sees what',
  'Routes and error codes',
  'Copy the shape of',
  'Acceptance criteria',
  'Reuse and UX',
  'Data changes (with grants)',
  'Open questions',
]);

const HEADER_LINE = /^## .*$/gm;

/**
 * The text under `## <heading>` (escaped, anchored: `## Goal and scope` is not Goal) up to the next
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

/** The set of `## ` lines, without trailing whitespace. @param {string} text */
function headingSet(text) {
  return new Set([...text.matchAll(HEADER_LINE)].map(([line]) => line.trimEnd()));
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
 * a missing heading (`docs:<spec>:heading-missing:<heading>`) or an empty heading (`docs:<spec>:heading-empty:<heading>`), only when the
 * spec is new or changed (spec-koppen/AC-1 to AC-3). `oldFile` is the path on the merge-base on a rename (default `file`).
 * @param {{ file: string, text: string, old: string | null, oldFile?: string }} spec
 * @returns {Violation[]}
 */
export function specHeadingsViolations(spec) {
  const text = spec.text.replaceAll('\r\n', '\n');
  const old = spec.old?.replaceAll('\r\n', '\n') ?? null;
  const { file } = spec;
  const oldFile = spec.oldFile ?? file;
  if (ownerStatus(text) === 'withdrawn' || !changed({ file, text, old, oldFile })) return [];
  const headings = templateValue(text) === 'mini' ? HEADINGS_MINI : HEADINGS_FULL;
  return [
    ...headings.flatMap((heading) => {
      const content = contentUnder(text, heading);
      if (content === undefined)
        return [
          {
            key: `docs:${file}:heading-missing:${heading}`,
            message: `${file}: the heading "## ${heading}" is missing; a heading that does not apply stays with "n/a — reason" (spec spec-koppen)`,
          },
        ];
      return isEmpty(content)
        ? [
            {
              key: `docs:${file}:heading-empty:${heading}`,
              message: `${file}: the heading "## ${heading}" is empty or says only "n/a"; write content or "n/a — reason" (spec spec-koppen)`,
            },
          ]
        : [];
    }),
  ];
}
