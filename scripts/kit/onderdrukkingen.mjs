// Ratchet on ESLint suppressions (spec onderdrukkingen-ratchet): `eslint-suppressions.json` may only get smaller
// against `git merge-base origin/main HEAD`. On `pnpm lint` ESLint guards only the count per file and only as long as
// nobody changes the JSON file; this check catches the change of that file itself (`--suppress-all`, `--suppress-rule`).
//  - Per pair (file, lint rule), not per sum (AC-1): cleaning up in file A buys no new suppression in B. A
//    rename that git sees as a rename carries the count of the old path along.
//  - A lint rule without suppressions on the base is just as strict (AC-2), unless this PR introduces the rule itself: the
//    name is then in `eslint.config.js` and was not there on the base. Then a notice.
//  - Without a base or with an invalid base red in CI, locally a notice (AC-3). Notices show the state and cleanup work (AC-4).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { comparisonBase } from './basis.mjs';

/** @typedef {{ key: string, message: string }} Violation */
/** @typedef {Map<string, Map<string, number>>} Suppressions file → lint rule → count */

export const FILE = 'eslint-suppressions.json';
const SPEC = 'spec onderdrukkingen-ratchet';

/**
 * Reads `eslint-suppressions.json` (AC-3): null text is an empty file; otherwise an error per invalid place.
 * @param {string | null} text @returns {{ suppressions: Suppressions, errors: string[] }}
 */
export function readSuppressions(text) {
  /** @type {Suppressions} */
  const suppressions = new Map();
  if (text === null) return { suppressions, errors: [] };
  /** @type {unknown} */
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { suppressions, errors: ['no valid JSON'] };
  }
  if (!isObject(data)) return { suppressions, errors: ['no object'] };
  /** @type {string[]} */
  const errors = [];
  for (const [file, lines] of Object.entries(data)) {
    if (!isObject(lines)) {
      errors.push(`${file}: no object`);
      continue;
    }
    /** @type {Map<string, number>} */
    const perRule = new Map();
    for (const [line, value] of Object.entries(lines)) {
      const count = isObject(value) ? value['count'] : undefined;
      if (typeof count === 'number' && Number.isInteger(count) && count >= 0) perRule.set(line, count);
      else errors.push(`${file} → ${line}: count is no whole number ≥ 0`);
    }
    suppressions.set(file, perRule);
  }
  return { suppressions, errors };
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Sum per lint rule over all files (AC-1). @param {Suppressions} suppressions */
export function sumPerRule(suppressions) {
  /** @type {Map<string, number>} */
  const sum = new Map();
  for (const perRule of suppressions.values())
    for (const [line, count] of perRule) sum.set(line, (sum.get(line) ?? 0) + count);
  return sum;
}

/** Whether the base is invalid (AC-3). @param {string | null | undefined} baseRef */
const baseInvalid = (baseRef) => typeof baseRef === 'string' && readSuppressions(baseRef).errors.length > 0;

/** @param {string} detail @param {string} message @returns {Violation} */
const error = (detail, message) => ({ key: `onderdrukkingen:${detail}`, message: `${message} (${SPEC})` });

// Known limit (delta review of #457): the name counts anywhere in the text, also in a comment or a notice. A name that
// only turns up new that way turns the suppressions of that rule into a notice; the limit there is the owner review of
// eslint.config.js (gate path). A name that already occurred as text on the base never counts as introduced: that fails safe.
/** Whether the lint rule is in the config. `rails/x` as `'x'`, others with their full name. @param {string} line @param {string} config */
function inConfig(line, config) {
  const name = line.startsWith('rails/') ? line.slice('rails/'.length) : line;
  return [`'${name}'`, `"${name}"`, `\`${name}\``].some((form) => config.includes(form));
}

/**
 * Whether this PR introduces the lint rule (AC-2): its name is in the config now and not on the base.
 * @param {string} line @param {{ baseRef: string, now: string }} config
 */
export const entered = (line, config) => inConfig(line, config.now) && !inConfig(line, config.baseRef);

/**
 * @typedef {{ baseRef: string | null | undefined, now: string | null, renamed?: ReadonlyMap<string, string>,
 *   config?: { baseRef: string, now: string } }} Input
 * `basis` undefined: no merge-base; null: the file was missing there. `hernoemd`: new path → old path according to git.
 */

/**
 * Violations (AC-1, AC-2, AC-3): an invalid file in the worktree, or a pair (file, lint rule) that rises.
 * @param {Input} input @returns {Violation[]}
 */
export function suppressionViolations({ baseRef, now, renamed = new Map(), config = { baseRef: '', now: '' } }) {
  const current = readSuppressions(now);
  const form = current.errors.map((text) => error(`vorm:${text}`, `${FILE}: ${text}`));
  // Without a base or with an invalid one it does not compare (AC-3); in CI `onderdrukkingenUitGit` makes that red.
  if (baseRef === undefined || baseInvalid(baseRef)) return form;
  const previous = readSuppressions(baseRef).suppressions;
  /** @param {string} file @param {string} line */
  const permitted = (file, line) =>
    previous.get(file)?.get(line) ?? previous.get(renamed.get(file) ?? '')?.get(line) ?? 0;
  const rise = [...current.suppressions].flatMap(([file, perRule]) =>
    [...perRule]
      .filter(([line, count]) => count > permitted(file, line) && !entered(line, config))
      .map(([line, count]) =>
        error(
          `groei:${line}:${file}`,
          `${FILE}: ${file} → ${line} from ${String(permitted(file, line))} to ${String(count)}; fix the new violation instead of suppressing it. Never goes into .kit/baseline.json`,
        ),
      ),
  );
  return [...form, ...rise];
}

/**
 * Notices (AC-2, AC-4): introduced lint rules, the state per lint rule and the suppressions in changed files.
 * @param {{ baseRef: string | null, now: string | null, changed: readonly string[], config?: { baseRef: string, now: string } }} input
 * @returns {string[]}
 */
export function suppressionMessages({ baseRef, now, changed, config = { baseRef: '', now: '' } }) {
  const current = readSuppressions(now).suppressions;
  const previous = sumPerRule(readSuppressions(baseRef).suppressions);
  const sum = sumPerRule(current);
  const fresh = [...sum]
    .filter(([line, count]) => count > (previous.get(line) ?? 0) && entered(line, config))
    .map(
      ([line, count]) =>
        `note: ${FILE}: this PR introduces lint rule ${line} with ${String(count)} suppressions; name them per file in the PR (onderdrukkingen-ratchet/AC-2)`,
    );
  const stand = [...new Set([...sum.keys(), ...previous.keys()])]
    .sort((a, b) => a.localeCompare(b))
    .map((line) => `${line} ${String(sum.get(line) ?? 0)} (base ${String(previous.get(line) ?? 0)})`);
  const cleanable = changed.flatMap((file) =>
    [...(current.get(file) ?? new Map())]
      .filter(([, count]) => count > 0)
      .map(([line, count]) => `${file}: ${String(count)}× ${line}`),
  );
  return [
    ...fresh,
    ...(stand.length > 0 ? [`${FILE}: ${stand.join(', ')}; target per lint rule: R-CI-02`] : []),
    ...(cleanable.length > 0
      ? [`${FILE}: this PR touches files with suppressions, clean them up if possible: ${cleanable.join('; ')}`]
      : []),
  ];
}

/** @param {string} root @param {readonly string[]} args @returns {string | null} */
function git(root, args) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : null;
}

const CONFIG = 'eslint.config.js';

/** Renames according to `git diff -M --name-status -z`: new path → old path. @param {string} out */
export function readRenames(out) {
  /** @type {Map<string, string>} */
  const renamed = new Map();
  const parts = out.split('\0');
  for (let i = 0; i < parts.length; i += 1) {
    const status = parts[i] ?? '';
    if (/^[RC]\d*$/.test(status)) {
      if (status.startsWith('R')) renamed.set(parts[i + 2] ?? '', parts[i + 1] ?? '');
      i += 2;
    } else if (status !== '') i += 1;
  }
  return renamed;
}

/** @param {string} root @param {string} file */
const read = (root, file) => (existsSync(path.join(root, file)) ? readFileSync(path.join(root, file), 'utf8') : null);

/**
 * The state from git: the text on the merge-base (undefined without a merge-base, null when the file was missing there), in
 * the worktree, the renames and the changed files against the base, and the config in both places.
 * @param {string} root
 */
function fromGit(root) {
  const { baseRef, error } = comparisonBase(root);
  const now = read(root, FILE);
  const configNow = read(root, CONFIG) ?? '';
  if (baseRef === null)
    return {
      baseRef: undefined,
      error,
      now,
      changed: [],
      renamed: new Map(),
      config: { baseRef: '', now: configNow },
    };
  const changed = (git(root, ['diff', '--name-only', '-z', baseRef]) ?? '').split('\0').filter((f) => f !== '');
  const renamed = readRenames(git(root, ['diff', '-M', '--name-status', '-z', baseRef]) ?? '');
  // No config on the base: then nothing counts as introduced (AC-2), otherwise every rule would become a notice.
  const config = { baseRef: git(root, ['show', `${baseRef}:${CONFIG}`]) ?? configNow, now: configNow };
  return {
    baseRef: git(root, ['show', `${baseRef}:${FILE}`]),
    error,
    now,
    changed,
    renamed,
    config,
  };
}

/**
 * Strict channel of `pnpm ratchet` (AC-1 to AC-3); without a base red, locally and in CI (spec gate-basis); with an
 * invalid base red only in CI (`GITHUB_ACTIONS`).
 * @param {string} root @param {boolean} inCi @returns {Violation[]}
 */
export function suppressionsFromGit(root, inCi) {
  const stand = fromGit(root);
  // Without a base red locally and in CI (spec gate-basis); an invalid file on the base only in CI (AC-3).
  const noBase = stand.error === null ? [] : [error('geen-basis', `the ratchet on ${FILE}: ${stand.error}`)];
  const invalid = baseInvalid(stand.baseRef)
    ? [error('ongeldige-basis', `${FILE} on the merge-base is invalid; the ratchet checks nothing`)]
    : [];
  return [...noBase, ...(inCi ? invalid : []), ...suppressionViolations(stand)];
}

/** Notices for `pnpm ratchet` (AC-2, AC-3, AC-4). @param {string} root @returns {string[]} */
export function suppressionMessagesFromGit(root) {
  const stand = fromGit(root);
  if (stand.baseRef === undefined) return [];
  return [
    ...(baseInvalid(stand.baseRef)
      ? [`note: ${FILE} on the merge-base is invalid; the ratchet checks nothing (onderdrukkingen-ratchet/AC-3)`]
      : []),
    ...suppressionMessages(stand),
  ];
}

// Run on its own this file would report nothing and end with 0; only the ratchet calls the check (lesson #752).
// So no silent green: point to the gate, like check-docs.mjs.
if (import.meta.main) {
  console.error('✗ onderdrukkingen runs only through the ratchet: use `pnpm ratchet`.');
  process.exitCode = 1;
}
