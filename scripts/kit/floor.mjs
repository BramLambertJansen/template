// Floor list (spec floor-list): the shape of `.kit/floor.json`, which names per floor outcome the tests that prove it
// (plan docs/plans/backlog/framework-refactor.md §1 goal 3, D1, V4). Only Node built-ins: tickets 09 and 24 load this
// from a guard entry (scripts/kit/guard-imports.mjs). Reading titles is in floor-tests.mjs.

/** The first eight outcomes: `check:floor` still accepts a base with exactly these (floor-gate/AC-8). */
export const FIRST_FLOOR_OUTCOMES = Object.freeze([
  'authentication',
  'authorization',
  'data-isolation',
  'secrets',
  'supply-chain',
  'negative-security-tests',
  'review-of-risk-work',
  'required-checks',
]);

/** The floor outcomes, in order (§1 goal 3). */
export const FLOOR_OUTCOMES = Object.freeze([...FIRST_FLOOR_OUTCOMES, 'agent-boundaries', 'data-access']);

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
 * @param {readonly string[]} [outcomes] the expected outcome names, in order
 * @returns {string[]}
 */
export function floorShape(value, outcomes = FLOOR_OUTCOMES) {
  if (!isObject(value)) return ['floor list: not an object'];
  const errors = Object.keys(value)
    .filter((key) => !TOP_LEVEL.has(key))
    .map((key) => `floor list: unknown top-level key ${key}`);
  if ('$comment' in value && typeof value['$comment'] !== 'string') errors.push('floor list: $comment is not a string');
  const listed = value['outcomes'];
  if (!isObject(listed)) return [...errors, 'floor list: outcomes is missing'];
  const keys = Object.keys(listed);
  for (const key of outcomes) if (!keys.includes(key)) errors.push(`floor list: outcome ${key} is missing`);
  for (const key of keys) if (!outcomes.includes(key)) errors.push(`floor list: unknown outcome ${key}`);
  const known = keys.filter((key) => outcomes.includes(key));
  const expected = outcomes.filter((key) => known.includes(key));
  if (known.join() !== expected.join())
    errors.push(`floor list: outcomes out of order, expected ${outcomes.join(', ')}`);
  return [...errors, ...known.flatMap((key) => outcomeErrors(listed[key], key))];
}

/**
 * Next to the files the list names: the floor files themselves (spec floor-list), the landing script, the route script that
 * decides who lands (spec minimum-route/AC-4), the module that lets the main session land a skill (spec
 * land-own-skills/AC-16), and the attack corpora, the security registry, the security exceptions of an app and the kit table list that security.sql runs, which are no test files and
 * so cannot stand in the list (agent-samenvoegen/AC-14).
 */
export const VLOER_EIGEN = Object.freeze([
  '.kit/floor.json',
  'scripts/kit/floor.mjs',
  'scripts/kit/floor-tests.mjs',
  'scripts/kit/floor-gate.mjs',
  'scripts/kit/pr-merge.mjs',
  'scripts/kit/merge-door.mjs',
  'scripts/kit/route.mjs',
  'scripts/kit/own-skills.mjs',
  'test/hooks/rolhek-aanvalscorpus.ts',
  'test/hooks/rolhek-padcorpus.ts',
  'test/security/resources.ts',
  'test/security/app/oracle.ts',
  'test/security/app/resources.ts',
  'db/tests/app/security.psql',
  'db/tests/kit/tables.psql',
]);

/** The git hook files: hard refusals of the landing script (agent-samenvoegen/AC-14). @type {ReadonlySet<string>} */
export const KERN_BESTANDEN = new Set(['lefthook.yml', 'lefthook-local.yml']);

/** The files the floor list protects, with the floor files themselves; throws on an invalid list. @param {unknown} lijst */
export function vloerBestanden(lijst) {
  if (!isObject(lijst) || !isObject(lijst['outcomes']) || floorShape(lijst).length > 0)
    throw new Error('floor list unreadable');
  const named = Object.values(lijst['outcomes']).flatMap((entries) =>
    Array.isArray(entries) ? entries.flatMap((entry) => (isObject(entry) ? [String(entry['file'])] : [])) : [],
  );
  return new Set([...VLOER_EIGEN, ...named]);
}
