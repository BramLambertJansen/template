// Floor gate (spec floor-gate, `pnpm check:floor`): the floor list `.kit/floor.json` may lose an entry or a test title
// against the merge-base only when the PR body names the drop on a `Floor-drop:` line. Outside a pull request a drop is a
// notice. Shape and tree checks (floor.mjs, floor-tests.mjs) always apply. A `Floor-drop:` line makes a drop visible, it
// is not consent: `pnpm pr:merge` still leaves every floor change to the owner (agent-samenvoegen/AC-14).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { vergelijkingsbasis } from './basis.mjs';
import { FIRST_FLOOR_OUTCOMES, FLOOR_OUTCOMES, floorShape } from './floor.mjs';
import { floorViolations } from './floor-tests.mjs';

const FLOOR_FILE = '.kit/floor.json';
const PREFIX = 'check:floor: ';
const DECLARATION = /^\s*(?:[-*]\s+)?Floor-drop: (\S+) (\S+)(?: "(.*)")? -- (.*\S.*)$/;

/** @typedef {{ outcome: string, file: string, title?: string }} Drop */

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Shape errors of the base list; one with exactly the first eight outcomes is valid too (floor-gate/AC-8).
 * @param {unknown} base */
function baseShape(base) {
  if (floorShape(base, FIRST_FLOOR_OUTCOMES).length === 0) return [];
  return floorShape(base).map((line) => `base ${line}`);
}

/**
 * The entries of one outcome as file to titles (null for a .sql entry); unusable parts are left out.
 * @param {unknown} list @param {string} outcome
 * @returns {Map<string, string[] | null>}
 */
function entriesOf(list, outcome) {
  const outcomes = isObject(list) ? list['outcomes'] : undefined;
  const entries = isObject(outcomes) ? outcomes[outcome] : undefined;
  /** @type {Map<string, string[] | null>} */
  const found = new Map();
  if (!Array.isArray(entries)) return found;
  for (const entry of entries) {
    if (!isObject(entry) || typeof entry['file'] !== 'string') continue;
    const titles = entry['titles'];
    found.set(entry['file'], Array.isArray(titles) ? titles.filter((t) => typeof t === 'string') : null);
  }
  return found;
}

/**
 * Every entry or title of `base` that `head` lacks under the same outcome (floor-gate/AC-1).
 * @param {unknown} base @param {unknown} head
 * @returns {Drop[]}
 */
export function floorDrops(base, head) {
  return FLOOR_OUTCOMES.flatMap((outcome) => {
    const now = entriesOf(head, outcome);
    return [...entriesOf(base, outcome)].flatMap(([file, titles]) => {
      if (!now.has(file)) return [{ outcome, file }];
      const kept = now.get(file) ?? [];
      return (titles ?? []).filter((title) => !kept.includes(title)).map((title) => ({ outcome, file, title }));
    });
  });
}

/**
 * The drops that a PR body declares with `Floor-drop: <outcome> <file> ["<title>"] -- <reason>` (floor-gate/AC-2).
 * @param {string | null} body
 * @returns {Drop[]}
 */
export function declaredDrops(body) {
  if (body === null || body === '') return [];
  return body.split('\n').flatMap((raw) => {
    const found = DECLARATION.exec(raw.replace(/\r$/, ''));
    const [, outcome, file, title] = found ?? [];
    if (outcome === undefined || file === undefined || !FLOOR_OUTCOMES.includes(outcome)) return [];
    return [title === undefined ? { outcome, file } : { outcome, file, title }];
  });
}

/**
 * Whether a declaration covers a drop. A line without a title covers the whole entry and every title of the file; a line
 * with a title covers only that title (a title-less drop needs a title-less line).
 * @param {Drop} drop @param {Drop} declared
 */
const covers = (drop, declared) =>
  declared.outcome === drop.outcome &&
  declared.file === drop.file &&
  (declared.title === undefined || declared.title === drop.title);

/** @param {Drop} drop */
const dropLine = ({ outcome, file, title }) =>
  title === undefined
    ? `${outcome}: ${file}: dropped from the floor list`
    : `${outcome}: ${file}: test "${title}" dropped from the floor list`;

/**
 * Errors and notices of the floor list (floor-gate/AC-3). `base` null compares nothing.
 * @param {{ base: unknown, head: unknown, read: (file: string) => string | null, body: string | null, strict: boolean }} input
 * @returns {{ errors: string[], notices: string[] }}
 */
export function floorGate({ base, head, read, body, strict }) {
  const baseErrors = base === null ? [] : baseShape(base);
  const errors = [...baseErrors, ...floorShape(head), ...floorViolations(head, read)];
  if (base === null || baseErrors.length > 0) return { errors, notices: [] };
  const declared = declaredDrops(body);
  const open = floorDrops(base, head)
    .filter((drop) => !declared.some((d) => covers(drop, d)))
    .map(dropLine);
  return strict ? { errors: [...errors, ...open], notices: [] } : { errors, notices: open };
}

/** @param {string} root @param {readonly string[]} args */
function git(root, args) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  return { ok: r.status === 0, out: r.stdout ?? '', err: `${r.error?.message ?? ''}${r.stderr ?? ''}`.trim() };
}

/**
 * The parsed list of the base: null when there is no base commit or no list on it; a thrown error when it cannot be read.
 * @param {string} root
 */
function readBase(root) {
  const { basis, fout } = vergelijkingsbasis(root);
  if (fout !== null) throw new Error(fout);
  if (basis === null) return null;
  const listed = git(root, ['ls-tree', '--name-only', basis, '--', FLOOR_FILE]);
  if (!listed.ok) throw new Error(`git ls-tree failed: ${listed.err}`);
  if (listed.out.trim() === '') return null;
  const shown = git(root, ['show', `${basis}:${FLOOR_FILE}`]);
  if (!shown.ok) throw new Error(`git show failed: ${shown.err}`);
  return JSON.parse(shown.out);
}

/** @param {string} root @param {NodeJS.ProcessEnv} env */
function check(root, env) {
  /** @param {string} file */
  const read = (file) => (existsSync(path.join(root, file)) ? readFileSync(path.join(root, file), 'utf8') : null);
  const text = read(FLOOR_FILE);
  if (text === null) throw new Error(`${FLOOR_FILE} is missing`);
  const head = JSON.parse(text);
  const strict = env['GITHUB_EVENT_NAME'] === 'pull_request';
  return floorGate({ base: readBase(root), head, read, body: env['PR_BODY'] ?? null, strict });
}

/** @param {string} root @param {NodeJS.ProcessEnv} env */
function main(root, env) {
  try {
    const { errors, notices } = check(root, env);
    for (const line of errors) process.stderr.write(`${PREFIX}${line}\n`);
    for (const line of notices)
      process.stdout.write(`${PREFIX}notice: ${line}; CI on the PR refuses it unless the PR body names it\n`);
    if (errors.length > 0) process.exitCode = 1;
  } catch (error) {
    process.stderr.write(`${PREFIX}${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main(process.cwd(), process.env);
