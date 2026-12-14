// The Markdown checks of the invariance CLI (spec english-conversion-tools, deel C; ADR 0116, criteria B1, B2), kept
// apart from scripts/kit/invariance-checks.mjs, whose token checks load the TypeScript compiler, so a reader of Markdown
// alone (check-docs rule 19, and through it feiten.mjs) runs without it. invariance-checks.mjs re-exports both.
//   B1 bucketCompare    numbers, R-ids, code spans, URLs, AC and ADR ids and paths of a Markdown file, as multisets
//   B2 structureCompare headings, list items, table rows and checkboxes of a Markdown file
import { AC_NR } from '../../rails/hooks/lib/ac-id.mjs';
import { dutchRid } from './rename-map.mjs';

// --- B1 -----------------------------------------------------------------------------------------------------------------

/** @typedef {[string, RegExp, (match: string) => string]} Bucket */

/** Code spans come first and are lexed per paragraph, after the fenced blocks (AC-36). @type {Bucket} */
const CODE_SPANS = ['code spans', /(`+)([\s\S]*?)\1/g, (match) => match.replace(/^`+|`+$/g, '')];

/**
 * Bucket patterns in extraction order: each match is cut out of the text before the next bucket runs, so a path inside
 * a code span or a number inside an R-id is counted once, in the first bucket.
 * @type {readonly Bucket[]}
 */
const OTHER_BUCKETS = [
  ['urls', /https?:\/\/[^\s)>\]"']+/g, (match) => match.replace(/#.*$/, '').replace(/[.,;:!?]+$/, '')],
  ['r-ids', /\bR-[A-Z]+-\d+\b/g, (match) => match],
  // `\b` after the id: `n/AC-5bc` and `n/AC-5B` are no id, also not `n/AC-5b` (gebouwd-zonder-nummer/AC-30).
  ['ids', new RegExp(`\\b[a-z0-9][a-z0-9-]*\\/${AC_NR}\\b|\\bADR \\d{4}\\b`, 'g'), (match) => match],
  ['paths', /[\w.@-]*(?:\/[\w.@-]+)+\.[A-Za-z0-9]+/g, (match) => match.replace(/\.+$/, '')],
  ['numbers', /\d+(?:[.,]\d+)*/g, normaliseNumber],
];
/** @type {readonly Bucket[]} */
const BUCKETS = [CODE_SPANS, ...OTHER_BUCKETS];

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

/**
 * The opening or closing run of a fenced code block on a line, or an empty string. As in CommonMark, text after a
 * backtick run may not contain a backtick, so a line that opens with an inline span (```` ```pnpm test``` ````) is no fence.
 * @param {string} line
 */
function fenceRun(line) {
  const match = /^\s*(`{3,}(?=[^`]*$)|~{3,})/.exec(line);
  return match?.[1] ?? '';
}

/**
 * Splits a Markdown text into fenced code blocks and blocks of prose (AC-36, lesson #1251). A fence (``` or ~~~) ends
 * at a closing run of the same character that is at least as long, or at the end of the text when it never closes;
 * each fence is one code-span item, its inner lines as written. Prose breaks into blocks at a blank line, a heading, a
 * table row and a list item, so a code span never crosses a paragraph, as in CommonMark.
 * @param {string} text
 * @returns {{ fences: string[], blocks: string[] }}
 */
function markdownBlocks(text) {
  /** @type {string[]} */
  const fences = [];
  /** @type {string[][]} */
  const blocks = [[]];
  /** @type {{ run: string, lines: string[] } | null} */
  let fence = null;
  for (const line of text.split('\n')) {
    const run = fenceRun(line);
    if (fence !== null) {
      /** @type {boolean} */
      const closes = run !== '' && run[0] === fence.run[0] && run.length >= fence.run.length;
      if (closes) {
        fences.push(fence.lines.join('\n'));
        fence = null;
      } else fence.lines.push(line);
    } else if (run !== '') {
      fence = { run, lines: [line.trim().slice(run.length)] };
      blocks.push([]);
    } else if (line.trim() === '' || /^\s*(?:#{1,6}\s|\||(?:[-*+]|\d+[.)])\s)/.test(line)) blocks.push([line]);
    else blocks.at(-1)?.push(line);
  }
  if (fence !== null) fences.push(fence.lines.join('\n'));
  return { fences, blocks: blocks.map((lines) => lines.join('\n')) };
}

/** @param {string} text @returns {Map<string, string[]>} */
function buckets(text) {
  const [codeName, codePattern, codeItem] = CODE_SPANS;
  const { fences, blocks } = markdownBlocks(text);
  const spans = blocks.flatMap((block) => [...block.matchAll(codePattern)].map((match) => codeItem(match[0])));
  /** @type {Map<string, string[]>} */
  const found = new Map([[codeName, [...fences, ...spans].filter((value) => value !== '')]]);
  let rest = blocks.map((block) => block.replace(codePattern, ' ')).join('\n');
  for (const [name, pattern, item] of OTHER_BUCKETS) {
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

/** A whole R-id inside a bucket item, such as a code span (`R-WORK-7a` whole, `R-WORKX-1` its own prefix). */
const RID = /(?<![\w-])R-[A-Z]+-\d+[a-z]?(?![\w-])/g;

/**
 * B1: one difference per bucket whose multiset changed, `<bucket>: -<old item> +<new item>`. An R-id whose prefix is
 * one of `prefixes` (state `both` or `new-only`) counts under its Dutch name in every bucket, so an old id and its
 * new form (`R-WORK-07` for its Dutch prefix) are no change, also inside a code span; the rest of the item is still compared as written (spec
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
  return BUCKETS.flatMap(([name]) => bucketDifference(name, before.get(name) ?? [], after.get(name) ?? []));
}

/** @param {string} name @param {readonly string[]} before @param {readonly string[]} after */
export function bucketDifference(name, before, after) {
  const removed = surplus(before, after);
  const added = surplus(after, before);
  if (removed.length === 0 && added.length === 0) return [];
  return [[`${name}:`, ...removed.map((item) => `-${item}`), ...added.map((item) => `+${item}`)].join(' ')];
}

// --- B2 -----------------------------------------------------------------------------------------------------------------

/** Lines outside fenced code blocks. @param {string} text */
function proseLines(text) {
  let fence = '';
  return text.split('\n').filter((line) => {
    const open = fenceRun(line);
    if (fence !== '') {
      if (open !== '' && open[0] === fence[0] && open.length >= fence.length) fence = '';
      return false;
    }
    if (open !== '') {
      fence = open;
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
