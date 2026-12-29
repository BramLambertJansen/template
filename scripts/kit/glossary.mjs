// Glossary check of the English conversion (spec english-conversion-tools, deel E; ADR 0116, criterion B4).
// docs/glossary.md holds Dutch → English tables with an optional third column "Avoid" (rejected translations). The
// strict channel `glossary` in `pnpm ratchet` is red when one Dutch cell has two English translations (P4), when a
// `token` entry of .kit/rename-map.json has no glossary row, and when a line added against the comparison base uses an
// avoid term outside a code span. Only in the template: an app need not have docs/glossary.md.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { comparisonBase } from './basis.mjs';
import { CODESPAN } from './markdown.mjs';
import { readRenameMap, RENAME_MAP } from './rename-map.mjs';
import { inTemplate } from './template-release.mjs';

export const GLOSSARY = 'docs/glossary.md';

/** @typedef {{ key: string, message: string }} Violation */
/** @typedef {{ line: number, dutch: string, english: string, avoid: string[] }} Row */

/** @param {string} key @param {string} message @returns {Violation} */
const violation = (key, message) => ({ key: `glossary:${key}`, message });

/** A cell without backticks and outer spaces. @param {string} text */
export const bare = (text) => text.replaceAll('`', '').trim();

/** @param {string} line */
function cells(line) {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

/**
 * The rows of every table whose header starts with `Dutch`; the separator row is skipped.
 * @param {string} text
 * @returns {Row[]}
 */
export function glossaryRows(text) {
  /** @type {Row[]} */
  const rows = [];
  let inTable = false;
  text.split('\n').forEach((line, index) => {
    if (!line.trim().startsWith('|')) {
      inTable = false;
      return;
    }
    const [dutch = '', english = '', avoid = ''] = cells(line);
    if (dutch === 'Dutch') inTable = true;
    else if (inTable && !/^:?-+:?$/.test(dutch))
      rows.push({ line: index + 1, dutch, english, avoid: avoid.split(',').map(bare).filter(Boolean) });
  });
  return rows;
}

/** P4: one Dutch cell, one English term. @param {readonly Row[]} rows @returns {Violation[]} */
function translationViolations(rows) {
  /** @type {Map<string, string>} */
  const first = new Map();
  /** @type {Violation[]} */
  const found = [];
  for (const row of rows) {
    const key = bare(row.dutch).toLowerCase();
    const earlier = first.get(key);
    if (earlier === undefined) first.set(key, row.english);
    else if (earlier !== row.english)
      found.push(
        violation(
          `two-translations:${key}`,
          `${GLOSSARY}:${String(row.line)}: "${bare(row.dutch)}" has two translations: "${earlier}" and "${row.english}"`,
        ),
      );
  }
  return found;
}

/** A case-insensitive regex for `term` as a whole word (no letter, digit or `_` beside it). @param {string} term */
export const wholeWord = (term) =>
  new RegExp(`(?<![\\p{L}\\p{N}_])${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}_])`, 'iu');

/** Every `token` entry of the rename map has a row. @param {string} root @param {readonly Row[]} rows */
function tokenViolations(root, rows) {
  const map = readRenameMap(root);
  if ('error' in map) return [];
  return map.entries
    .filter((entry) => entry.kind === 'token')
    .filter((entry) => !rows.some((row) => wholeWord(entry.old).test(bare(row.dutch))))
    .map((entry) => violation(`token:${entry.old}`, `${RENAME_MAP}: token "${entry.old}" has no row in ${GLOSSARY}`));
}

/** @typedef {{ file: string, line: number, text: string }} Added */

/**
 * The added lines of a `--unified=0` diff. A `+++ ` line is a file header only outside a hunk: inside one it is an added
 * line that starts with `++`. Each hunk header says how many lines it adds. Expects the `b/` destination prefix that
 * `addedLinesSince` forces with `--dst-prefix=b/`.
 * @param {string} diff
 * @returns {Added[]}
 */
export function parseAdded(diff) {
  /** @type {Added[]} */
  const lines = [];
  let file = '';
  let next = 0;
  let remaining = 0;
  for (const raw of diff.replaceAll('\r\n', '\n').split('\n')) {
    if (remaining > 0 && raw.startsWith('+')) {
      if (file !== '') lines.push({ file, line: next, text: raw.slice(1) });
      next += 1;
      remaining -= 1;
    } else if (raw.startsWith('@@')) {
      const hunk = /\+(\d+)(?:,(\d+))?/.exec(raw);
      next = Number(hunk?.[1] ?? '0');
      remaining = Number(hunk?.[2] ?? '1');
    } else if (remaining === 0 && raw.startsWith('+++ '))
      file = raw === '+++ /dev/null' ? '' : raw.slice(4).replace(/^b\//, '').replace(/\t$/, '');
  }
  return lines;
}

/**
 * The lines added between the base and the working tree, or why git could not give them. A failed or cut-off diff is
 * red, never an empty diff. Shared with the `old-rids` channel, so both read the same diff.
 * @param {string} root
 * @param {string} baseRef
 * @returns {{ lines: Added[] } | { error: string }}
 */
export function addedLinesSince(root, baseRef) {
  const r = spawnSync(
    'git',
    // --inter-hunk-context=0: a configured diff.interHunkContext would put context lines in a hunk, which parseAdded
    // does not count. --src-prefix/--dst-prefix: a configured diff.noprefix, diff.srcPrefix or diff.dstPrefix would
    // change the `+++ b/` header parseAdded reads the file name from (--default-prefix needs git 2.41).
    [
      '-c',
      'core.quotePath=false',
      'diff',
      '-M',
      '--unified=0',
      '--inter-hunk-context=0',
      '--src-prefix=a/',
      '--dst-prefix=b/',
      '--no-color',
      '--no-ext-diff',
      baseRef,
      '--',
    ],
    { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
  );
  if (r.error !== undefined) return { error: r.error.message };
  if (r.status !== 0) return { error: (r.stderr || `exit ${String(r.status)}`).trim().split('\n')[0] ?? '' };
  return { lines: parseAdded(r.stdout) };
}

/** Avoid terms in added lines outside code spans. @param {string} root @param {readonly Row[]} rows */
function avoidViolations(root, rows) {
  const avoiding = rows.flatMap((row) => row.avoid.map((term) => ({ row, term, pattern: wholeWord(term) })));
  if (avoiding.length === 0) return [];
  const { baseRef } = comparisonBase(root);
  if (baseRef === null) return [violation('no-base', 'glossary: no comparison base (git fetch origin main)')];
  const added = addedLinesSince(root, baseRef);
  if ('error' in added) return [violation('git-diff', `glossary: git diff failed (${added.error})`)];
  return added.lines
    .filter(({ file }) => file !== GLOSSARY)
    .flatMap(({ file, line, text }) => {
      const prose = text.replace(CODESPAN, ' ');
      return avoiding
        .filter(({ pattern }) => pattern.test(prose))
        .map(({ row, term }) =>
          violation(
            `avoid:${file}:${String(line)}:${term}:${bare(row.dutch)}`,
            `${file}:${String(line)}: "${term}" is not the frozen translation of "${row.dutch}"; use "${row.english}"`,
          ),
        );
    });
}

/**
 * Strict channel `glossary` (B4). Outside the template: `[]`.
 * @param {string} root
 * @returns {Violation[]}
 */
export function glossaryViolations(root) {
  if (!inTemplate(root)) return [];
  const file = path.join(root, GLOSSARY);
  if (!existsSync(file)) return [violation('missing', `glossary: ${GLOSSARY} missing`)];
  const rows = glossaryRows(readFileSync(file, 'utf8'));
  return [...translationViolations(rows), ...tokenViolations(root, rows), ...avoidViolations(root, rows)];
}

if (import.meta.main) {
  console.error('✗ glossary: run through pnpm ratchet (strict channel).');
  process.exitCode = 1;
}
