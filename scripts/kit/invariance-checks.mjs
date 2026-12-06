// Content checks of the invariance CLI (spec english-conversion-tools, deel C; ADR 0116, criteria A2, A4, A5, B1, B2).
// Each check compares the text of one file before and after a mechanical commit and returns its differences; an empty
// list means the commit changed nothing the check guards. `scripts/kit/invariance.mjs` picks the checks per kind.
//   A2 testInventory    test cases, skips, describes and expects of a test file (counted in code only); only a loss
//                       is a difference, testInventoryGrowth lists the growth as notes (AC-33)
//   A4 tokenCompare     the token stream without comments, and every directive comment, of a JS/TS file
//   A5 renameCompare    the token stream with identifiers renamed only as the rename map says
//   B1 bucketCompare    numbers, R-ids, code spans, URLs, AC and ADR ids and paths of a Markdown file, as multisets
//   B2 structureCompare headings, list items, table rows and checkboxes of a Markdown file
import { testInventory, testInventoryCounts, testInventoryGrowth } from './invariance-code.mjs';
import { renameCompare, tokenCompare } from './invariance-tokens.mjs';
import { dutchRid } from './rename-map.mjs';

export { renameCompare, testInventory, testInventoryCounts, testInventoryGrowth, tokenCompare };

// --- B1 -----------------------------------------------------------------------------------------------------------------

/**
 * Bucket patterns in extraction order: each match is cut out of the text before the next bucket runs, so a path inside
 * a code span or a number inside an R-id is counted once, in the first bucket.
 * @type {readonly [string, RegExp, (match: string) => string][]}
 */
const BUCKETS = [
  ['code spans', /(`+)([\s\S]*?)\1/g, (match) => match.replace(/^`+|`+$/g, '')],
  ['urls', /https?:\/\/[^\s)>\]"']+/g, (match) => match.replace(/#.*$/, '').replace(/[.,;:!?]+$/, '')],
  ['r-ids', /\bR-[A-Z]+-\d+\b/g, (match) => match],
  ['ids', /\b[a-z0-9][a-z0-9-]*\/AC-\d+\b|\bADR \d{4}\b/g, (match) => match],
  ['paths', /[\w.@-]*(?:\/[\w.@-]+)+\.[A-Za-z0-9]+/g, (match) => match.replace(/\.+$/, '')],
  ['numbers', /\d+(?:[.,]\d+)*/g, normaliseNumber],
];

/** `1.000` and `1,000` are 1000; `0,98` is 0.98 (spec, Randgevallen "Numbers in B1"). @param {string} match */
function normaliseNumber(match) {
  const parts = match.split(/([.,])/);
  let out = parts[0] ?? '';
  for (let index = 1; index < parts.length; index += 2) {
    const digits = parts[index + 1] ?? '';
    out += digits.length === 3 ? digits : `.${digits}`;
  }
  return out;
}

/** @param {string} text @returns {Map<string, string[]>} */
function buckets(text) {
  let rest = text;
  /** @type {Map<string, string[]>} */
  const found = new Map();
  for (const [name, pattern, item] of BUCKETS) {
    const items = [...rest.matchAll(pattern)].map((match) => item(match[0])).filter((value) => value !== '');
    found.set(name, items);
    rest = rest.replace(pattern, ' ');
  }
  return found;
}

/** Items of `a` not matched one-to-one in `b`, in order. @param {readonly string[]} a @param {readonly string[]} b */
function surplus(a, b) {
  const left = [...b];
  return a.filter((value) => {
    const index = left.indexOf(value);
    if (index === -1) return true;
    left.splice(index, 1);
    return false;
  });
}

/** A whole R-id inside a bucket item, such as a code span (`R-WERK-7a` whole, `R-WERKX-1` its own prefix). */
const RID = /(?<![\w-])R-[A-Z]+-\d+[a-z]?(?![\w-])/g;

/**
 * B1: one difference per bucket whose multiset changed, `<bucket>: -<old item> +<new item>`. An R-id whose prefix is
 * one of `prefixes` (state `both` or `new-only`) counts under its Dutch name in every bucket, so `R-WERK-07` →
 * `R-WORK-07` is no change, also inside a code span; the rest of the item is still compared as written (spec
 * english-conversion-expand/AC-30).
 * @param {string} oldText
 * @param {string} newText
 * @param {readonly import('./rename-map.mjs').Entry[]} [prefixes]
 * @returns {string[]}
 */
export function bucketCompare(oldText, newText, prefixes = []) {
  const canonical = (/** @type {Map<string, string[]>} */ found) =>
    prefixes.length === 0
      ? found
      : new Map(
          [...found].map(([name, items]) => [
            name,
            items.map((item) => item.replace(RID, (id) => dutchRid(id, prefixes))),
          ]),
        );
  const before = canonical(buckets(oldText));
  const after = canonical(buckets(newText));
  return BUCKETS.flatMap(([name]) => {
    const removed = surplus(before.get(name) ?? [], after.get(name) ?? []);
    const added = surplus(after.get(name) ?? [], before.get(name) ?? []);
    if (removed.length === 0 && added.length === 0) return [];
    return [[`${name}:`, ...removed.map((item) => `-${item}`), ...added.map((item) => `+${item}`)].join(' ')];
  });
}

// --- B2 -----------------------------------------------------------------------------------------------------------------

/** Lines outside fenced code blocks. @param {string} text */
function proseLines(text) {
  let fence = '';
  return text.split('\n').filter((line) => {
    const open = /^\s*(`{3,}|~{3,})/.exec(line);
    if (fence !== '') {
      if (open !== null && open[1]?.[0] === fence[0] && (open[1]?.length ?? 0) >= fence.length) fence = '';
      return false;
    }
    if (open !== null) {
      fence = open[1] ?? '';
      return false;
    }
    return true;
  });
}

/** @param {string} text */
function structure(text) {
  const lines = proseLines(text);
  return {
    headings: lines.flatMap((line) => /^(#{1,6})\s/.exec(line)?.[1]?.length ?? []).join(','),
    'list items': lines.flatMap((line) => /^(\s*)(?:[-*+]|\d+[.)])\s/.exec(line)?.[1]?.length ?? []).join(','),
    'table rows': String(lines.filter((line) => /^\s*\|/.test(line)).length),
    checkboxes: lines
      .flatMap((line) => /^\s*(?:[-*+]|\d+[.)])\s+\[([ xX])\]/.exec(line)?.[1]?.toLowerCase() ?? [])
      .join(''),
  };
}

/**
 * B2: `structure: <part>: <old> -> <new>` for each changed part (heading levels in order, list item indents in order,
 * the number of table rows, checkbox states in order).
 * @param {string} oldText
 * @param {string} newText
 * @returns {string[]}
 */
export function structureCompare(oldText, newText) {
  const before = structure(oldText);
  const after = structure(newText);
  return Object.entries(before).flatMap(([part, value]) => {
    const next = Object.entries(after).find(([name]) => name === part)?.[1] ?? '';
    return value === next
      ? []
      : [`structure: ${part}: ${value === '' ? '(none)' : value} -> ${next === '' ? '(none)' : next}`];
  });
}
