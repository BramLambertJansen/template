// Path table (ADR 0079, spec padtabel): how strongly a path is protected is in one place, `paths` in .claude/gates.json,
// per glob `write` (gate, beforeReview, alwaysAsk; missing = free) and `decision` (agent, owner, decision-pr;
// missing = owner). Per column the strictest value over all matching globs wins. The role gate and check-docs read the
// derived lists from `derived()`. Pure: the caller supplies the parsed gates.json, possibly extended with the app file via
// `combined()` (spec app-padtabel).
// `gatesFrom()` is the one loader of both files: it checks the closed list of keys and values.

/**
 * @typedef {'free' | 'gate' | 'beforeReview' | 'alwaysAsk'} Write
 * @typedef {'agent' | 'owner' | 'decision-pr'} Decision
 * @typedef {{ write: Write, decision: Decision }} Level
 * @typedef {{ write: Write, decision: Decision, sources: { write: string[], decision: string[] } }} PathLevel
 * @typedef {{ gates: string[], beforeReview: string[], alwaysAsk: string[], critical: string[] }} Derived
 */

/** @type {readonly Write[]} */
export const WRITING = ['free', 'gate', 'beforeReview', 'alwaysAsk'];
/** @type {readonly Decision[]} */
export const DECISION = ['agent', 'owner', 'decision-pr'];
/** @type {Level} */
const DEFAULT_CHOICE = { write: 'free', decision: 'owner' };
/** @type {Level} */
export const STRICTEST = { write: 'alwaysAsk', decision: 'decision-pr' };
// The floor (spec padtabel, How it works 6; spec app-padtabel for the app file): each of these paths has a row of its own with
// alwaysAsk and decision-pr in every repo.
export const FLOOR = [
  '.github/**',
  '.claude/hooks/**',
  '.claude/settings.json',
  '.claude/gates.json',
  '.claude/decisions.json',
  'package.json',
  'pnpm-lock.yaml',
  '.claude/gates.app.json',
];
export const APP_FILE = '.claude/gates.app.json';
export const PATHS_MISSING = '.claude/gates.json: "paths" is missing';

/**
 * Glob language of the path table and the role gate: `**\/` zero or more directories, `**` everything, `*` within one
 * directory, `?` one character.
 * @param {string} glob @param {string} rel
 */
export function globMatch(glob, rel) {
  let pattern = '';
  for (let index = 0; index < glob.length; index += 1) {
    const char = glob[index] ?? '';
    if (glob.startsWith('**/', index)) {
      pattern += '(?:.*/)?';
      index += 2;
    } else if (glob.startsWith('**', index)) {
      pattern += '.*';
      index += 1;
    } else if (char === '*') pattern += '[^/]*';
    else if (char === '?') pattern += '[^/]';
    else pattern += char.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${pattern}$`).test(rel);
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/** @param {unknown} raw @param {string} key */
function field(raw, key) {
  return isObject(raw) ? Object.entries(raw).find(([k]) => k === key)?.[1] : undefined;
}

/** @param {unknown} raw @param {string} key */
const has = (raw, key) => isObject(raw) && Object.keys(raw).includes(key);

/** @param {unknown} value @returns {value is Write} */
const isWrite = (value) => WRITING.some((level) => level === value && level !== 'free');
/** @param {unknown} value @returns {value is Decision} */
const isDecision = (value) => DECISION.some((level) => level === value);

/** @param {unknown} value */
const display = (value) => (typeof value === 'string' ? value : JSON.stringify(value));

// The closed list of keys at the top of gates.json (spec english-conversion-contract, rule 2). A key outside it is an error,
// so a misspelled safeguard never passes silently.
export const GATES_KEYS = Object.freeze([
  '$comment',
  'paths',
  'maintenance',
  'approvers',
  'worktreeIgnore',
  'lesson',
  'testPaths',
  'generated',
  'migrations',
  'mcpReadOnly',
  'writeAccess',
  'selfLoading',
  'merge',
  'jsonGates',
  'template',
  'ownSkills',
  'autoRunner',
]);
const MERGE_VALUES = ['owner', 'non-critical'];
const WRITE_ROLES = ['main-session', 'architect', 'developer', 'tester', 'reviewer'];

/**
 * The parsed `.claude/gates.json` (or with `file` the app file), checked against the closed list: a key at the top, the
 * value of `merge` and a role in `writeAccess`. Throws `<file>: unknown key "…"` or `<file>: unknown value "…" for "…"`.
 * A row of `paths` is judged by `rowErrors`, where an unreadable one counts as the strictest. No object: unchanged.
 * @param {unknown} raw @param {string} [file] @returns {unknown}
 */
export function gatesFrom(raw, file = '.claude/gates.json') {
  if (!isObject(raw)) return raw;
  const unknown = Object.keys(raw).find((key) => !GATES_KEYS.includes(key));
  if (unknown !== undefined) throw new Error(`${file}: unknown key "${unknown}"`);
  const refuse = (/** @type {unknown} */ value, /** @type {string} */ key) => {
    throw new Error(`${file}: unknown value "${display(value)}" for "${key}"`);
  };
  const merge = field(raw, 'merge');
  if (has(raw, 'merge') && !MERGE_VALUES.some((value) => value === merge)) refuse(merge, 'merge');
  const access = field(raw, 'writeAccess');
  const role = isObject(access) ? Object.keys(access).find((name) => !WRITE_ROLES.includes(name)) : undefined;
  if (role !== undefined) refuse(role, 'writeAccess');
  return raw;
}

/**
 * Why a row is not readable (the text after `paths.<glob>: `); `row without a column` for `{}`, which is readable.
 * @param {unknown} row @returns {string[]}
 */
export function rowErrors(row) {
  if (!isObject(row)) return [`unknown value ${display(row)}`];
  const errors = Object.entries(row).flatMap(([key, value]) => {
    if (key === 'write') return isWrite(value) ? [] : [`unknown value ${display(value)}`];
    if (key === 'decision') return isDecision(value) ? [] : [`unknown value ${display(value)}`];
    return [`unknown key ${key}`];
  });
  return Object.keys(row).length === 0 ? ['row without a column'] : errors;
}

/**
 * The level of one row with per column whether it comes from the row (not from the default); unreadable counts as the
 * strictest.
 * @param {unknown} row @returns {Level & { own: { write: boolean, decision: boolean } }}
 */
export function rowLevel(row) {
  const readable = isObject(row) && rowErrors(row).every((error) => error === 'row without a column');
  if (!readable) return { ...STRICTEST, own: { write: true, decision: true } };
  const write = field(row, 'write');
  const decision = field(row, 'decision');
  return {
    write: isWrite(write) ? write : DEFAULT_CHOICE.write,
    decision: isDecision(decision) ? decision : DEFAULT_CHOICE.decision,
    own: { write: isWrite(write), decision: isDecision(decision) },
  };
}

/**
 * `paths` from the parsed gates.json. Throws when it is missing or no object.
 * @param {unknown} raw @returns {Record<string, unknown>}
 */
export function pathsOf(raw) {
  const table = gatesFrom(raw);
  if (!has(table, 'paths')) throw new Error(PATHS_MISSING);
  const paths = field(table, 'paths');
  if (!isObject(paths)) throw new Error('.claude/gates.json: paths is not an object');
  return paths;
}

/** @param {readonly string[]} list @param {string} value */
const rank = (list, value) => list.indexOf(value);

/**
 * The level of a path according to `paths`: per column the strictest value of all matching rows, with the globs that supply
 * it (`default` if the value comes from the default). Throws without `paths`.
 * @param {string} path @param {unknown} raw @returns {PathLevel}
 */
export function pathLevel(path, raw) {
  const paths = pathsOf(raw);
  const fitting = Object.entries(paths)
    .filter(([glob]) => globMatch(glob, path))
    .map(([glob, row]) => ({ glob, ...rowLevel(row) }));
  const write = WRITING[Math.max(0, ...fitting.map((row) => rank(WRITING, row.write)))] ?? 'free';
  const decision = fitting.length === 0 ? 'owner' : (DECISION[Math.max(...fitting.map((row) => rank(DECISION, row.decision)))] ?? 'owner');
  /** @param {'write' | 'decision'} column @param {string} value */
  const sources = (column, value) => {
    const globs = fitting.filter((row) => row[column] === value && row.own[column]).map((row) => row.glob);
    return globs.length === 0 ? ['default'] : globs;
  };
  return { write, decision, sources: { write: sources('write', write), decision: sources('decision', decision) } };
}

/**
 * `paths` from the parsed app file (spec app-padtabel); throws if the file is no object or `paths` is missing or no
 * object, so that a reader fails closed instead of silently ignoring app rows.
 * @param {unknown} app @returns {Record<string, unknown>}
 */
function appPaths(app) {
  if (!isObject(app)) throw new Error(`${APP_FILE}: not an object`);
  const paths = field(gatesFrom(app, APP_FILE), 'paths');
  if (!isObject(paths)) throw new Error(`${APP_FILE}: paths is not an object`);
  return paths;
}

/**
 * An own key, also for a glob like `__proto__` (an assignment would then set the prototype and drop the row).
 * @param {Record<string, unknown>} target @param {string} key @param {unknown} value
 */
const put = (target, key, value) =>
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });

/**
 * A level as a row; `write` free leaves the column out (free is no row value), `decision` is always there.
 * @param {Level} level @returns {Record<string, string>}
 */
const asRow = ({ write, decision }) => (write === 'free' ? { decision } : { write, decision });

/**
 * An app row as it counts on reading: unreadable is the strictest, `agent` counts as `owner` (an app loosens nothing);
 * otherwise the row itself.
 * @param {unknown} row
 */
function appRow(row) {
  if (!isObject(row) || rowErrors(row).some((error) => error !== 'row without a column')) return { ...STRICTEST };
  return field(row, 'decision') === 'agent' ? { ...row, decision: 'owner' } : row;
}

/**
 * The path table of the template extended with the app file `.claude/gates.app.json` (spec app-padtabel): `app` is the
 * parsed app content or null. Template rows stay in their place, then the app globs the template does not have; the same
 * glob gets the strictest value per column (unreadable on either side: `STRICTEST`). Only `paths` of the app file counts.
 * Throws on an invalid file of either kind.
 * @param {unknown} raw @param {unknown} app @returns {unknown}
 */
export function combined(raw, app) {
  if (app === null) return raw;
  const extra = appPaths(app);
  const paths = pathsOf(raw);
  /** @type {Record<string, unknown>} */
  const together = { ...paths };
  for (const [glob, row] of Object.entries(extra)) {
    const own = appRow(row);
    if (!Object.keys(paths).includes(glob)) {
      put(together, glob, own);
      continue;
    }
    const template = rowLevel(field(paths, glob));
    const added = rowLevel(own);
    put(together, glob, asRow({
      write: WRITING[Math.max(rank(WRITING, template.write), rank(WRITING, added.write))] ?? 'alwaysAsk',
      decision: DECISION[Math.max(rank(DECISION, template.decision), rank(DECISION, added.decision))] ?? 'decision-pr',
    }));
  }
  return { ...(isObject(raw) ? raw : {}), paths: together };
}

/**
 * The globs from the app file, for the origin `<glob> (app)` in `facts.mjs path`; with `raw` without the globs the template
 * already has (in a green repo there are none).
 * @param {unknown} app @param {unknown} [raw] @returns {string[]}
 */
export function appGlobs(app, raw = null) {
  const template = raw === null ? null : pathsOf(raw);
  return Object.keys(appPaths(app)).filter((glob) => template === null || !Object.keys(template).includes(glob));
}

/**
 * The derived lists (spec padtabel, How it works 2–4): `gates` = write ≥ gate except a key that is a file in
 * `jsonGates`, `beforeReview` = write ≥ beforeReview, `alwaysAsk` = write alwaysAsk, `critical` = decision-pr ∪
 * write alwaysAsk; an empty list is empty (no fallback).
 * @param {unknown} raw @returns {Derived}
 */
export function derived(raw) {
  const paths = pathsOf(raw);
  const json = field(raw, 'jsonGates');
  const jsonFiles = isObject(json) ? Object.keys(json) : [];
  const rows = Object.entries(paths).map(([glob, row]) => ({ glob, ...rowLevel(row) }));
  /** @param {(row: Level) => boolean} check */
  const globs = (check) => rows.filter((row) => check(row)).map((row) => row.glob);
  return {
    gates: globs((row) => rank(WRITING, row.write) >= 1).filter((glob) => !jsonFiles.includes(glob)),
    beforeReview: globs((row) => rank(WRITING, row.write) >= 2),
    alwaysAsk: globs((row) => row.write === 'alwaysAsk'),
    critical: globs((row) => row.decision === 'decision-pr' || row.write === 'alwaysAsk'),
  };
}

// The two repository keys of gates.json (ADR 0045 point 8, spec template-repo). Here, without imports, so that app:init and
// check-core load them in a copy; role-gate.mjs exports them too.

/** `{ "repository": "<owner>/<repo>" }` or missing; every other form throws. @param {unknown} found */
export function maintenanceOf(found) {
  return repositoryKey(found, 'maintenance');
}

/**
 * Spec template-repo: the identity of the template, also in an app (`maintenance` is only the mark "this is the template").
 * Same form as `maintenanceOf`. @param {unknown} found
 */
export function templateOf(found) {
  return repositoryKey(found, 'template');
}

/**
 * `templateOf` on the text of a `.claude/gates.json`: the one parser for check-core and app:init. Throws on invalid JSON
 * or a wrong form; missing gives `undefined`. @param {string} text
 */
export function templateFromGates(text) {
  /** @type {unknown} */
  const raw = JSON.parse(text);
  const found = typeof raw === 'object' && raw !== null ? Object.entries(raw).find(([name]) => name === 'template')?.[1] : undefined;
  return templateOf(found);
}

/** @param {unknown} found @param {string} name */
function repositoryKey(found, name) {
  if (found === undefined) return undefined;
  const entries = typeof found === 'object' && found !== null && !Array.isArray(found) ? Object.entries(found) : [];
  const repository = entries.length === 1 && entries[0]?.[0] === 'repository' ? entries[0][1] : undefined;
  if (typeof repository !== 'string' || !/^[\w-]+\/[\w.-]+$/.test(repository))
    throw new Error(`.claude/gates.json: ${name} is not { "repository": "<owner>/<repo>" }`);
  return { repository };
}
