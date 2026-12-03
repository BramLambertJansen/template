// Glossary check of the English conversion (spec english-conversion-tools, deel E; ADR 0116, criterion B4).
// docs/glossary.md holds Dutch → English tables with an optional third column "Avoid" (rejected translations). The
// strict channel `glossary` in `pnpm ratchet` is red when one Dutch cell has two English translations (P4), when a
// `token` entry of .kit/rename-map.json has no glossary row, and when a line added against the comparison base uses an
// avoid term outside a code span. Only in the template: an app need not have docs/glossary.md.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { vergelijkingsbasis } from './basis.mjs';
import { CODESPAN } from './markdown.mjs';
import { readRenameMap, RENAME_MAP } from './rename-map.mjs';
import { inTemplate } from './template-release.mjs';

export const GLOSSARY = 'docs/glossary.md';

/** @typedef {{ key: string, message: string }} Violation */
/** @typedef {{ line: number, dutch: string, english: string, avoid: string[] }} Row */

/** @param {string} key @param {string} message @returns {Violation} */
const violation = (key, message) => ({ key: `glossary:${key}`, message });

/** @param {string} text */
const bare = (text) => text.replaceAll('`', '').trim();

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
    else if (inTable && !/^-+$/.test(dutch))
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

/** @param {string} term */
const wholeWord = (term) =>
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

/**
 * The lines added between the base and the working tree, with their new line numbers.
 * @param {string} root
 * @param {string} basis
 * @returns {{ file: string, line: number, text: string }[]}
 */
function addedLines(root, basis) {
  const r = spawnSync('git', ['diff', '-M', '--unified=0', '--no-color', '--no-ext-diff', basis, '--'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  /** @type {{ file: string, line: number, text: string }[]} */
  const lines = [];
  let file = '';
  let next = 0;
  for (const raw of (r.stdout ?? '').split('\n')) {
    if (raw.startsWith('+++ ')) file = raw === '+++ /dev/null' ? '' : raw.slice(6);
    else if (raw.startsWith('@@')) next = Number(/\+(\d+)/.exec(raw)?.[1] ?? '0');
    else if (raw.startsWith('+') && file !== '') lines.push({ file, line: next++, text: raw.slice(1) });
  }
  return lines;
}

/** Avoid terms in added lines outside code spans. @param {string} root @param {readonly Row[]} rows */
function avoidViolations(root, rows) {
  const avoiding = rows.flatMap((row) => row.avoid.map((term) => ({ row, term, pattern: wholeWord(term) })));
  if (avoiding.length === 0) return [];
  const { basis } = vergelijkingsbasis(root);
  if (basis === null) return [violation('no-base', 'glossary: no comparison base (git fetch origin main)')];
  return addedLines(root, basis)
    .filter(({ file }) => file !== GLOSSARY)
    .flatMap(({ file, line, text }) => {
      const prose = text.replace(CODESPAN, ' ');
      return avoiding
        .filter(({ pattern }) => pattern.test(prose))
        .map(({ row, term }) =>
          violation(
            `avoid:${file}:${String(line)}:${term}`,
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
