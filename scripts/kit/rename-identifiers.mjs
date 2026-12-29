// `node scripts/kit/rename-identifiers.mjs <list.json> [--dry-run]` (spec english-conversion-identifiers, part A, rules
// 2 and 3), run from the repository root. The list holds `{ "in": "<file or directory/>", "old": "…", "new": "…" }` and
// `{ "value": "…", "new": "…" }`. Every edit is computed on one state of the code and judged by A5 in memory; one red
// file means nothing is written. Edits under `.claude/` and `test/setup/` are printed for Edit instead of written. It
// then lists the places that read an old name or value as text. Exit 0 done, 1 refused, 2 usage error.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { analyzeRename, applyEdits, formatted, judgeRename, runOf } from './invariance-rename.mjs';
import { places } from './rename-places.mjs';
import { declarationsOf, loadProjects, locationsOf, readable, replacement } from './rename-project.mjs';

/** @typedef {import('./rename-project.mjs').Entry} Entry */
/** @typedef {{ value: string, new: string }} Value */
/** @typedef {{ file: string, before: string, replaced: string, after: string }} Edited */

const BY_HAND = /^(?:\.claude|test\/setup)\//;
const USAGE = 'usage: node scripts/kit/rename-identifiers.mjs <list.json> [--dry-run]';

/** @param {string} file @returns {{ entries: Entry[], values: Value[] }} */
function readList(file) {
  /** @type {unknown} */
  const data = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(data)) throw new Error('rename-identifiers: the list is not an array');
  /** @type {{ entries: Entry[], values: Value[] }} */
  const list = { entries: [], values: [] };
  for (const item of data) {
    const text = (/** @type {string} */ key) => {
      const value = Object(item)[key];
      return typeof value === 'string' && value !== '' ? value : undefined;
    };
    const [scope, old, value, next] = [text('in'), text('old'), text('value'), text('new')];
    const named = scope !== undefined || old !== undefined;
    if (next !== undefined && value !== undefined && !named) list.values.push({ value, new: next });
    else if (next !== undefined && value === undefined && scope !== undefined && old !== undefined)
      list.entries.push({ in: scope, old, new: next });
    else throw new Error(`rename-identifiers: not an entry: ${JSON.stringify(item)}`);
  }
  return list;
}

/**
 * The new text of every file with a location.
 * @param {string} root @param {ReturnType<typeof locationsOf>['locations']} locations
 * @returns {Promise<Edited[]>}
 */
async function editedFiles(root, locations) {
  const files = Map.groupBy(locations.values(), (location) => location.file);
  const edited = [];
  for (const [file, found] of files) {
    const before = readFileSync(path.join(root, file), 'utf8');
    const edits = found.map((location) => {
      const end = location.start + location.length;
      return { start: location.start, end, text: replacement(location, before.slice(location.start, end)) };
    });
    const replaced = applyEdits(before, edits);
    edited.push({ file, before, replaced, after: await formatted(file, replaced) });
  }
  return edited;
}

/** What A5 says about the edits of all files together. @param {readonly Edited[]} edited */
async function refusals(edited) {
  const analyses = edited.map(({ file, before, after }) => analyzeRename(before, after, file));
  const run = runOf(analyses);
  const lines = [];
  for (const analysis of analyses)
    lines.push(...(await judgeRename(analysis, run)).map((difference) => `${analysis.file}: ${difference}`));
  return lines;
}

/** The new lines of a file that goes in with Edit, and whether it is formatted after that. @param {Edited} edited */
function byHand({ file, before, replaced, after }) {
  const old = before.split('\n');
  const lines = replaced
    .split('\n')
    .flatMap((line, i) => (line === old[i] ? [] : [`edit by hand: ${file}:${String(i + 1)}: ${line}`]));
  return after === replaced ? lines : [...lines, `format after the edit: ${file}`];
}

/**
 * Renames what the list names, in the working directory `root`.
 * @param {string} root @param {{ entries: Entry[], values: Value[] }} list
 */
export async function planRename(root, { entries, values }) {
  const projects = loadProjects(root);
  const { declarations, missing } = declarationsOf(root, projects, entries);
  if (missing.length > 0) {
    const refused = missing.map((entry) => `rename-identifiers: no declaration "${entry.old}" in ${entry.in}`);
    return { refused, edited: [], listed: [] };
  }
  const { locations, refused } = locationsOf(root, declarations);
  if (refused.length > 0) return { refused, edited: [], listed: [] };
  const edited = await editedFiles(root, locations);
  const terms = [
    ...readable(declarations),
    ...values.map((item) => ({ old: item.value, new: item.new, property: false })),
  ];
  const listed = places({ root, projects, terms, edited: new Set(locations.keys()) });
  return { refused: await refusals(edited), edited, listed };
}

/** @param {readonly string[]} args */
async function main(args) {
  const flags = args.filter((arg) => arg.startsWith('--'));
  const [listFile, ...rest] = args.filter((arg) => !arg.startsWith('--'));
  if (listFile === undefined || rest.length > 0 || flags.some((flag) => flag !== '--dry-run')) {
    console.error(USAGE);
    return 2;
  }
  const root = process.cwd();
  const { refused, edited, listed } = await planRename(root, readList(listFile));
  if (refused.length > 0) {
    for (const line of refused) console.error(line);
    return 1;
  }
  for (const file of edited)
    if (BY_HAND.test(file.file)) for (const line of byHand(file)) console.info(line);
    else if (!flags.includes('--dry-run')) writeFileSync(path.join(root, file.file), file.after);
  for (const line of listed) console.info(line);
  return 0;
}

if (import.meta.main)
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    // A list, tsconfig or Prettier config that cannot be read stops before the first write; a write that fails can leave
    // earlier files changed.
    console.error(`rename-identifiers: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
