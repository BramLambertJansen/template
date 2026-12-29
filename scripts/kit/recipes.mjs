// Spec agent-recepten: the recipe card docs/operations/recepten.md as the facts section `recepten` and as the source for
// the check docs:recept-rolhek (recipe-role-gate.mjs). Pure: the caller reads the file.

import { canonical, pairAlternation } from '../../rails/hooks/lib/bilingual.mjs';

export const CARD = 'docs/operations/recepten.md';
// Each column takes only its own Dutch or English word from the shared word table (spec english-conversion-expand, deel J).
const HEADING = new RegExp(
  `^\\|\\s*${pairAlternation('recipeTable', 'Taak')}\\s*\\|\\s*${pairAlternation('recipeTable', 'Lokaal')}\\s*\\|\\s*Cloud\\s*\\|\\s*$`,
);
const SEPARATOR = /^\|[\s:|-]+\|\s*$/;

/** @typedef {{ task: string, local: string, cloud: string, line: number }} Row */
/** @typedef {{ json: unknown, heading: string, content: unknown }} Section */

/**
 * The cells of a table line, as in GFM: only a `|` without a `\` before it separates; `\|` becomes a literal `|`.
 * @param {string} line @returns {string[]}
 */
export function cells(line) {
  const inside = line
    .trim()
    .replace(/^\|/, '')
    .replace(/(?<!\\)\|$/, '');
  return inside.split(/(?<!\\)\|/).map((cell) => cell.replace(/\\\|/g, '|').trim());
}

/**
 * The rows of the card with their line number (1-based); `idem` in Cloud is the value of Lokaal. Without a heading no rows.
 * @param {string} text @returns {Row[]}
 */
export function cardRows(text) {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => HEADING.test(line));
  if (start === -1) return [];
  /** @type {Row[]} */
  const rows = [];
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    if (!line.trimStart().startsWith('|')) break;
    if (SEPARATOR.test(line)) continue;
    const [task = '', local = '', cloud = ''] = cells(line);
    rows.push({ task, local, cloud: canonical('recipeTable', cloud) === 'idem' ? local : cloud, line: index + 1 });
  }
  return rows;
}

/** @param {string} text @returns {{ task: string, local: string, cloud: string }[]} */
export function recipeRows(text) {
  return cardRows(text).map(({ task, local, cloud }) => ({ task, local, cloud }));
}

/**
 * The facts section: per row the cell of the current runtime, with `all` both columns.
 * @param {string | null} text @param {{ cloud: boolean, all: boolean }} options @returns {Section}
 */
export function recipesSection(text, { cloud, all }) {
  const heading = `runtime ${cloud ? 'cloud' : 'local'} (CLAUDE_CODE_REMOTE); source ${CARD}; --alle shows both columns`;
  const rows = text === null ? [] : recipeRows(text);
  /** @type {unknown[]} */
  let content;
  if (text === null) content = [`${CARD} is missing`];
  else if (rows.length === 0) content = [`${CARD}: no table with | Taak | Lokaal | Cloud |`];
  else content = all ? rows : rows.map((row) => ({ task: row.task, command: cloud ? row.cloud : row.local }));
  return { json: content, heading, content };
}
