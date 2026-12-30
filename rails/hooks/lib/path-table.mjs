// Path table (ADR 0079, spec padtabel): how strongly a path is protected is in one place, `paden` in .claude/gates.json,
// per glob `schrijven` (gate, voorReview, altijdVragen; missing = vrij) and `besluit` (agent, eigenaar, besluit-pr;
// missing = eigenaar). Per column the strictest value over all matching globs wins. The role gate and check-docs read the
// derived lists from `derived()`. Pure: the caller supplies the parsed gates.json, possibly extended with the app file via
// `combined()` (spec app-padtabel).
// The old form (lists without `paden`) is passed on as it is, with `OLD_CRITICAL`; both forms at once throws.

/**
 * @typedef {'vrij' | 'gate' | 'voorReview' | 'altijdVragen'} Write
 * @typedef {'agent' | 'eigenaar' | 'besluit-pr'} Decision
 * @typedef {{ schrijven: Write, besluit: Decision }} Level
 * @typedef {{ schrijven: Write, besluit: Decision, sources: { schrijven: string[], besluit: string[] } }} PathLevel
 * @typedef {{ gates: string[], voorReview: string[] | undefined, altijdVragen: string[] | undefined, kritiek: string[] }} Derived
 */

// The `KRITIEK` of scripts/kit/lane.mjs at 30cc352 (ADR 0062 point 2), frozen for the old form (spec padtabel, How it works 4).
export const OLD_CRITICAL = [
  'src/core/api/auth/**',
  'src/core/api/db/**',
  'db/init/**',
  'rails/hooks/**',
  'scripts/kit/check-document-status.mjs',
  'scripts/kit/lane.mjs',
  'scripts/kit/functional-ui-status.mjs',
  'scripts/kit/status-git.mjs',
  'scripts/kit/github-evidence.mjs',
  'scripts/kit/diff-guard.mjs',
  'scripts/kit/pr-verify.mjs',
  'scripts/kit/check-roadmap.mjs',
  'scripts/kit/roadmap-item.mjs',
  'scripts/kit/document-status.mjs',
  'scripts/kit/gates.mjs',
  'scripts/kit/agent-merge.mjs',
  'scripts/kit/pr-merge.mjs',
];

/** @type {readonly Write[]} */
export const WRITING = ['vrij', 'gate', 'voorReview', 'altijdVragen'];
/** @type {readonly Decision[]} */
export const DECISION = ['agent', 'eigenaar', 'besluit-pr'];
/** @type {Level} */
const DEFAULT_CHOICE = { schrijven: 'vrij', besluit: 'eigenaar' };
/** @type {Level} */
export const STRICTEST = { schrijven: 'altijdVragen', besluit: 'besluit-pr' };
const OLD_LISTS = ['gates', 'voorReview', 'altijdVragen'];
// The floor (spec padtabel, How it works 6; spec app-padtabel for the app file): each of these paths has a row of its own with
// altijdVragen and besluit-pr in every repo.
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
export const OLD_FORM_WITHOUT_PATHS = '.claude/gates.json: old form without paths; convert the lists to paths (ADR 0079)';
export const PATHS_BESIDES_OLD = '.claude/gates.json: paths next to the old lists';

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

/** @param {unknown} value @returns {value is string[]} */
const textList = (value) => Array.isArray(value) && value.every((item) => typeof item === 'string');

/** @param {unknown} value @returns {value is Write} */
const isWrite = (value) => WRITING.some((level) => level === value && level !== 'vrij');
/** @param {unknown} value @returns {value is Decision} */
const isDecision = (value) => DECISION.some((level) => level === value);

/** @param {unknown} value */
const display = (value) => (typeof value === 'string' ? value : JSON.stringify(value));

// English names (spec english-conversion-expand, part F; ADR 0116). The pairs are inlined here because this file has no
// imports (app:init and check-core load it in a copy); they equal the concepts gatesKey, pathRowKey, writeValue,
// decisionValue, mergeValue and actorValue of rails/hooks/lib/bilingual.mjs,
// which test/rails/expand-config.test.ts checks. A reader turns an English word into the Dutch one before it compares
// anything (D2); both names of one key is an error that names both (D8). `vrij`/`free` is no row value and is not turned
// around, so that `free`, like `vrij`, stays an unknown value.

/** @typedef {readonly (readonly [string, string])[]} Paren */
/** @type {Paren} */
export const KEY_PAREN = [
  ['paden', 'paths'],
  ['onderhoud', 'maintenance'],
  ['goedkeurders', 'approvers'],
  ['werkmapNegeer', 'worktreeIgnore'],
  ['leerpunt', 'lesson'],
  ['testpaden', 'testPaths'],
  ['gegenereerd', 'generated'],
  ['migraties', 'migrations'],
  ['mcpLezen', 'mcpReadOnly'],
  ['schrijfrecht', 'writeAccess'],
  ['zelfladend', 'selfLoading'],
];
/** @type {Paren} */
const ROW_KEY_PAREN = [
  ['schrijven', 'write'],
  ['besluit', 'decision'],
];
/** @type {Paren} */
const WRITE_PAREN = [
  ['voorReview', 'beforeReview'],
  ['altijdVragen', 'alwaysAsk'],
];
/** @type {Paren} */
const DECISION_PAREN = [
  ['eigenaar', 'owner'],
  ['besluit-pr', 'decision-pr'],
];
/** A level in English, for a text that someone reads; a value without a pair stays. @param {string} value */
export const englishLevel = (value) =>
  value === 'vrij' ? 'free' : ([...WRITE_PAREN, ...DECISION_PAREN].find(([dutch]) => dutch === value)?.[1] ?? value);
/** @type {Paren} */
const MERGE_PAREN = [
  ['eigenaar', 'owner'],
  ['niet-kritiek', 'non-critical'],
];
/** @type {Paren} */
const ACTOR_PAREN = [['hoofdsessie', 'main-session']];

/** The message of D8 (without a place). @param {string} dutch @param {string} english */
export const bothNames = (dutch, english) => `key "${dutch}" and "${english}" both present`;

/** The Dutch word of an English value from `paren`; every other value stays. @param {Paren} paren @param {unknown} value */
const valueFor = (paren, value) => paren.find(([, english]) => english === value)?.[0] ?? value;

/**
 * `object` with every English key from `paren` under its Dutch name, in the same place. If both names are there, `double`
 * gets the message and the Dutch value stays. No object: unchanged.
 * @param {unknown} object @param {Paren} paren @param {(message: string) => void} double @returns {unknown}
 */
function renamed(object, paren, double) {
  if (!isObject(object)) return object;
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const [key, value] of Object.entries(object)) {
    const pair = paren.find(([, english]) => english === key);
    if (pair === undefined) {
      if (!Object.keys(out).includes(key)) put(out, key, value);
      continue;
    }
    if (has(object, pair[0])) double(bothNames(pair[0], pair[1]));
    else put(out, pair[0], value);
  }
  return out;
}

/** @param {string} where @returns {(message: string) => never} */
const throwIt = (where) => (message) => {
  throw new Error(`${where}: ${message}`);
};

/**
 * A row of the path table in the Dutch form: columns `schrijven`/`besluit` and their values. Both names of a column go to
 * `double`.
 * @param {unknown} row @param {(message: string) => void} double @returns {unknown}
 */
function dutchRow(row, double) {
  const out = renamed(row, ROW_KEY_PAREN, double);
  if (!isObject(out)) return out;
  if (has(out, 'schrijven')) put(out, 'schrijven', valueFor(WRITE_PAREN, field(out, 'schrijven')));
  if (has(out, 'besluit')) put(out, 'besluit', valueFor(DECISION_PAREN, field(out, 'besluit')));
  return out;
}

/**
 * `paden` with every row in the Dutch form; both names in a row throws with file and glob.
 * @param {unknown} paden @param {string} file @returns {unknown}
 */
function dutchPaths(paden, file) {
  if (!isObject(paden)) return paden;
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const [glob, row] of Object.entries(paden)) put(out, glob, dutchRow(row, throwIt(`${file}: row "${glob}"`)));
  return out;
}

/**
 * The parsed `.claude/gates.json` (or with `file` the app file) in the Dutch form (D2): the keys, the rows of `paden`,
 * the value of `merge` and the role `main-session` in `schrijfrecht`. Throws on both names of one key, also in a row (D8).
 * Idempotent; no object: unchanged.
 * @param {unknown} raw @param {string} [file] @returns {unknown}
 */
export function dutchGates(raw, file = '.claude/gates.json') {
  const out = renamed(raw, KEY_PAREN, throwIt(file));
  if (!isObject(out)) return out;
  if (has(out, 'paden')) put(out, 'paden', dutchPaths(field(out, 'paden'), file));
  if (has(out, 'merge')) put(out, 'merge', valueFor(MERGE_PAREN, field(out, 'merge')));
  if (has(out, 'schrijfrecht'))
    put(out, 'schrijfrecht', renamed(field(out, 'schrijfrecht'), ACTOR_PAREN, throwIt(`${file}: schrijfrecht`)));
  return out;
}

/**
 * Why a row is not readable (the text after `paden.<glob>: `); `row without a column` for `{}`, which is readable. Reads the
 * English columns and values; both names of one column is an error that names both (D8).
 * @param {unknown} row @returns {string[]}
 */
export function rowErrors(row) {
  if (!isObject(row)) return [`unknown value ${display(row)}`];
  /** @type {string[]} */
  const double = [];
  const dutch = dutchRow(row, (message) => {
    double.push(message);
  });
  return [...double, ...rowErrorsDutch(dutch)];
}

/** `rowErrors` on a row in the Dutch form. @param {unknown} row @returns {string[]} */
function rowErrorsDutch(row) {
  if (!isObject(row)) return [`unknown value ${display(row)}`];
  const errors = Object.entries(row).flatMap(([key, value]) => {
    if (key === 'schrijven') return isWrite(value) ? [] : [`unknown value ${display(value)}`];
    if (key === 'besluit') return isDecision(value) ? [] : [`unknown value ${display(value)}`];
    return [`unknown key ${key}`];
  });
  return Object.keys(row).length === 0 ? ['row without a column'] : errors;
}

/**
 * The level of one row with per column whether it comes from the row (not from the default); unreadable counts as the
 * strictest.
 * @param {unknown} row @returns {Level & { own: { schrijven: boolean, besluit: boolean } }}
 */
export function rowLevel(row) {
  const readable = isObject(row) && rowErrors(row).every((error) => error === 'row without a column');
  if (!readable) return { ...STRICTEST, own: { schrijven: true, besluit: true } };
  const dutch = dutchRow(row, () => undefined);
  const schrijven = field(dutch, 'schrijven');
  const besluit = field(dutch, 'besluit');
  return {
    schrijven: isWrite(schrijven) ? schrijven : DEFAULT_CHOICE.schrijven,
    besluit: isDecision(besluit) ? besluit : DEFAULT_CHOICE.besluit,
    own: { schrijven: isWrite(schrijven), besluit: isDecision(besluit) },
  };
}

/**
 * `paden` from the parsed gates.json, or null in the old form. Throws if `paden` is no object or stands next to an old list.
 * @param {unknown} raw @returns {Record<string, unknown> | null}
 */
export function pathsOf(raw) {
  const dutch = dutchGates(raw);
  if (!has(dutch, 'paden')) return null;
  const paden = field(dutch, 'paden');
  if (!isObject(paden)) throw new Error('.claude/gates.json: paths is not an object');
  const block = field(dutch, 'agentMerge');
  if (OLD_LISTS.some((key) => has(dutch, key)) || has(block, 'toegestaan') || has(block, 'kritiek'))
    throw new Error(PATHS_BESIDES_OLD);
  return paden;
}

/** @param {readonly string[]} list @param {string} value */
const rank = (list, value) => list.indexOf(value);

/**
 * The level of a path according to `paden`: per column the strictest value of all matching rows, with the globs that supply
 * it (`standaard` if the value comes from the default). Throws in the old form.
 * @param {string} path @param {unknown} raw @returns {PathLevel}
 */
export function pathLevel(path, raw) {
  const paden = pathsOf(raw);
  if (paden === null) throw new Error(OLD_FORM_WITHOUT_PATHS);
  const fitting = Object.entries(paden)
    .filter(([glob]) => globMatch(glob, path))
    .map(([glob, row]) => ({ glob, ...rowLevel(row) }));
  const schrijven = WRITING[Math.max(0, ...fitting.map((row) => rank(WRITING, row.schrijven)))] ?? 'vrij';
  const besluit = fitting.length === 0 ? 'eigenaar' : (DECISION[Math.max(...fitting.map((row) => rank(DECISION, row.besluit)))] ?? 'eigenaar');
  /** @param {'schrijven' | 'besluit'} column @param {string} value */
  const sources = (column, value) => {
    const globs = fitting.filter((row) => row[column] === value && row.own[column]).map((row) => row.glob);
    return globs.length === 0 ? ['standaard'] : globs;
  };
  return { schrijven, besluit, sources: { schrijven: sources('schrijven', schrijven), besluit: sources('besluit', besluit) } };
}

/**
 * `paden` from the parsed app file (spec app-padtabel); throws if the file is no object or `paden` is missing or no
 * object, so that a reader fails closed instead of silently ignoring app rows.
 * @param {unknown} app @returns {Record<string, unknown>}
 */
function appPaths(app) {
  if (!isObject(app)) throw new Error(`${APP_FILE}: not an object`);
  const paden = field(dutchGates(app, APP_FILE), 'paden');
  if (!isObject(paden)) throw new Error(`${APP_FILE}: paths is not an object`);
  return paden;
}

/**
 * An own key, also for a glob like `__proto__` (an assignment would then set the prototype and drop the row).
 * @param {Record<string, unknown>} target @param {string} key @param {unknown} value
 */
const put = (target, key, value) =>
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });

/**
 * A level as a row; `schrijven` vrij leaves the column out (vrij is no row value), `besluit` is always there.
 * @param {Level} level @returns {Record<string, string>}
 */
const asRow = ({ schrijven, besluit }) => (schrijven === 'vrij' ? { besluit } : { schrijven, besluit });

/**
 * An app row as it counts on reading: unreadable is the strictest, `agent` counts as `eigenaar` (an app loosens nothing);
 * otherwise the row itself.
 * @param {unknown} row
 */
function appRow(row) {
  if (!isObject(row) || rowErrors(row).some((error) => error !== 'row without a column')) return { ...STRICTEST };
  return field(row, 'besluit') === 'agent' ? { ...row, besluit: 'eigenaar' } : row;
}

/**
 * The path table of the template extended with the app file `.claude/gates.app.json` (spec app-padtabel): `app` is the
 * parsed app content or null. Template rows stay in their place, then the app globs the template does not have; the same
 * glob gets the strictest value per column (unreadable on either side: `STRICTEST`). Only `paden` of the app file counts.
 * Throws on an invalid app file and on the old form with an app file.
 * @param {unknown} raw @param {unknown} app @returns {unknown}
 */
export function combined(raw, app) {
  if (app === null) return raw;
  const extra = appPaths(app);
  const paden = pathsOf(raw);
  if (paden === null) throw new Error(`${OLD_FORM_WITHOUT_PATHS}; ${APP_FILE} needs paden`);
  /** @type {Record<string, unknown>} */
  const together = { ...paden };
  for (const [glob, row] of Object.entries(extra)) {
    const own = appRow(row);
    if (!Object.keys(paden).includes(glob)) {
      put(together, glob, own);
      continue;
    }
    const template = rowLevel(field(paden, glob));
    const added = rowLevel(own);
    put(together, glob, asRow({
      schrijven: WRITING[Math.max(rank(WRITING, template.schrijven), rank(WRITING, added.schrijven))] ?? 'altijdVragen',
      besluit: DECISION[Math.max(rank(DECISION, template.besluit), rank(DECISION, added.besluit))] ?? 'besluit-pr',
    }));
  }
  const dutch = dutchGates(raw);
  return { ...(isObject(dutch) ? dutch : {}), paden: together };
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
 * The old form: the lists as they are (`voorReview` and `altijdVragen` may be missing), `kritiek` = `OLD_CRITICAL` plus
 * `altijdVragen ?? voorReview ?? gates`. Throws if `gates` is no list (as the readers do now).
 * @param {unknown} raw @returns {Derived}
 */
function oldForm(raw) {
  const gates = field(raw, 'gates');
  if (!textList(gates)) throw new Error('.claude/gates.json: gates is not a list');
  /** @param {string} key */
  const optional = (key) => {
    const value = field(raw, key);
    if (value === undefined) return undefined;
    if (!textList(value)) throw new Error(`.claude/gates.json: ${key} is not a list`);
    return value;
  };
  const voorReview = optional('voorReview');
  const altijdVragen = optional('altijdVragen');
  const kritiek = [...OLD_CRITICAL, ...(altijdVragen ?? voorReview ?? gates)];
  return { gates, voorReview, altijdVragen, kritiek };
}

/**
 * The derived lists (spec padtabel, How it works 2–4). New form: `gates` = schrijven ≥ gate except a key that is a file in
 * `jsonGates`, `voorReview` = schrijven ≥ voorReview, `altijdVragen` = schrijven altijdVragen, `kritiek` = besluit-pr ∪
 * schrijven altijdVragen; an empty list is empty (no fallback). Old form: see `oldForm`.
 * @param {unknown} raw @returns {Derived}
 */
export function derived(raw) {
  const paden = pathsOf(raw);
  if (paden === null) return oldForm(raw);
  const json = field(raw, 'jsonGates');
  const jsonFiles = isObject(json) ? Object.keys(json) : [];
  const rows = Object.entries(paden).map(([glob, row]) => ({ glob, ...rowLevel(row) }));
  /** @param {(row: Level) => boolean} check */
  const globs = (check) => rows.filter((row) => check(row)).map((row) => row.glob);
  return {
    gates: globs((row) => rank(WRITING, row.schrijven) >= 1).filter((glob) => !jsonFiles.includes(glob)),
    voorReview: globs((row) => rank(WRITING, row.schrijven) >= 2),
    altijdVragen: globs((row) => row.schrijven === 'altijdVragen'),
    kritiek: globs((row) => row.besluit === 'besluit-pr' || row.schrijven === 'altijdVragen'),
  };
}

// The two repository keys of gates.json (ADR 0045 point 8, spec template-repo). Here, without imports, so that app:init and
// check-core load them in a copy; role-gate.mjs exports them too.

/** `{ "repository": "<owner>/<repo>" }` or missing; every other form throws. @param {unknown} found */
export function maintenanceOf(found) {
  return repositoryKey(found, 'onderhoud');
}

/**
 * Spec template-repo: the identity of the template, also in an app (`onderhoud` is only the mark "this is the template").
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
