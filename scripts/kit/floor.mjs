// Floor list (spec floor-list): the shape of `.kit/floor.json`, which names per floor outcome the tests that prove it
// (plan docs/plans/backlog/framework-refactor.md §1 goal 3, D1, V4). Only Node built-ins: tickets 09 and 24 load this
// from a guard entry (scripts/kit/guard-imports.mjs). Reading titles is in floor-tests.mjs.

/** The floor outcomes, in order (§1 goal 3). */
export const FLOOR_OUTCOMES = Object.freeze([
  'authentication',
  'authorization',
  'data-isolation',
  'secrets',
  'supply-chain',
  'negative-security-tests',
  'review-of-risk-work',
  'required-checks',
]);

const TOP_LEVEL = new Set(['$comment', 'outcomes']);
const EXTENSION = /\.(tsx?|sql)$/;

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/** @param {string} file */
function pathError(file) {
  if (file.startsWith('/') || file.split('/').includes('..')) return 'path must be relative to the repo root';
  if (!EXTENSION.test(file)) return 'path must end in .ts, .tsx or .sql';
  return null;
}

/** @param {unknown} titles @param {string} where @returns {string[]} */
function titleErrors(titles, where) {
  if (!Array.isArray(titles) || titles.length === 0) return [`${where}: needs at least one title`];
  if (titles.some((title) => typeof title !== 'string' || title === '')) return [`${where}: a title is not a string`];
  const seen = new Set();
  return titles.flatMap((title) => {
    if (!seen.has(title)) {
      seen.add(title);
      return [];
    }
    return [`${where}: duplicate title "${String(title)}"`];
  });
}

/** @param {unknown} entry @param {string} outcome @returns {string[]} */
function entryErrors(entry, outcome) {
  if (!isObject(entry) || typeof entry['file'] !== 'string') return [`${outcome}: an entry needs a file`];
  const file = entry['file'];
  const where = `${outcome}: ${file}`;
  const bad = pathError(file);
  if (bad !== null) return [`${where}: ${bad}`];
  const extra = Object.keys(entry).filter((key) => key !== 'file' && key !== 'titles');
  if (extra.length > 0) return [`${where}: unknown key ${extra.join(', ')}`];
  if (file.endsWith('.sql')) return 'titles' in entry ? [`${where}: a .sql entry has no titles`] : [];
  return titleErrors(entry['titles'], where);
}

/** @param {unknown} entries @param {string} outcome @returns {string[]} */
function outcomeErrors(entries, outcome) {
  if (!Array.isArray(entries) || entries.length === 0) return [`${outcome}: needs at least one entry`];
  const files = new Set();
  return entries.flatMap((entry) => {
    const errors = entryErrors(entry, outcome);
    if (isObject(entry) && typeof entry['file'] === 'string') {
      if (files.has(entry['file'])) errors.push(`${outcome}: ${entry['file']}: file listed twice`);
      files.add(entry['file']);
    }
    return errors;
  });
}

/**
 * Shape errors of a parsed `.kit/floor.json`; empty when valid (floor-list/AC-1).
 * @param {unknown} value
 * @returns {string[]}
 */
export function floorShape(value) {
  if (!isObject(value)) return ['floor list: not an object'];
  const errors = Object.keys(value)
    .filter((key) => !TOP_LEVEL.has(key))
    .map((key) => `floor list: unknown top-level key ${key}`);
  if ('$comment' in value && typeof value['$comment'] !== 'string') errors.push('floor list: $comment is not a string');
  const outcomes = value['outcomes'];
  if (!isObject(outcomes)) return [...errors, 'floor list: outcomes is missing'];
  const keys = Object.keys(outcomes);
  for (const key of FLOOR_OUTCOMES) if (!keys.includes(key)) errors.push(`floor list: outcome ${key} is missing`);
  for (const key of keys) if (!FLOOR_OUTCOMES.includes(key)) errors.push(`floor list: unknown outcome ${key}`);
  const known = keys.filter((key) => FLOOR_OUTCOMES.includes(key));
  const expected = FLOOR_OUTCOMES.filter((key) => known.includes(key));
  if (known.join() !== expected.join())
    errors.push(`floor list: outcomes out of order, expected ${FLOOR_OUTCOMES.join(', ')}`);
  return [...errors, ...known.flatMap((key) => outcomeErrors(outcomes[key], key))];
}
