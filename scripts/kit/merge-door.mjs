// Who merges (spec agent-samenvoegen AC-1, AC-2, AC-12 and AC-13, ADR 0093 point 4): the path check per path (owner path,
// framework R-REPO-03) and the check on the status line of a spec (decision B1). Shared by `pnpm pr:merge` and
// `facts.mjs path`; so only built-in modules, the path table and `./field.mjs`, so `facts.mjs path` also works without a toolchain.
// The loader of the path table is shared by `facts.mjs path` and the preflight (AC-17).
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  APP_FILE,
  appGlobs,
  globMatch,
  dutchGates,
  maintenanceOf,
  pathLevel,
  combined,
} from '../../rails/hooks/lib/path-table.mjs';
import { fieldOf } from './field.mjs';

/** The parsed app file; invalid JSON throws with the name of the file. @param {string} file @returns {unknown} */
function readApp(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`${APP_FILE}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}

/**
 * The path table of the worktree in `root` (default the current directory): `.claude/gates.json` merged with the app file (spec
 * app-padtabel). `fromApp` are the globs only the app file has. Throws when one of the two
 * cannot be read; an error about the app file starts with its name.
 * @param {string} [root] @returns {{ fromApp: string[], table: unknown }}
 */
export function readPathTable(root = '.') {
  /** @type {unknown} */
  const gates = JSON.parse(readFileSync(path.join(root, '.claude/gates.json'), 'utf8'));
  const appPath = path.join(root, APP_FILE);
  const app = existsSync(appPath) ? readApp(appPath) : null;
  const fromApp = app === null ? [] : appGlobs(app, gates);
  return { fromApp, table: combined(gates, app) };
}

// The zones of `check-core`: in an app always an owner path (ADR 0093 point 4).
const CORE_ZONES = ['src/core/', 'docs/template/'];
const SPEC_DIRS = ['docs/specs/', 'docs/template/specs/'];

/** The globs from `migraties`; missing is empty, another shape throws. @param {unknown} table @returns {string[]} */
function migrations(table) {
  const list = fieldOf(table, 'migraties');
  if (list === undefined) return [];
  if (!Array.isArray(list) || !list.every((glob) => typeof glob === 'string'))
    throw new Error('.claude/gates.json: migraties is not a list');
  return list;
}

/**
 * Is a path an owner path, so the owner merges (ADR 0093 point 4, spec agent-samenvoegen AC-1 and AC-2)? In the
 * template (`maintenance.repository` is this repository): every path whose decision is not `agent`. In an app: decision
 * `besluit-pr`, write `voorReview` or higher, a migration, or a zone of `check-core`. `table` is the raw gates content,
 * already merged with the app file; throws on a path table that cannot be read (old shape, `paden` not an object).
 * English keys and values count as the Dutch ones (spec english-conversion-expand, part F).
 * @param {string} file @param {unknown} raw @param {string} repo @returns {boolean}
 */
export function protectedPath(file, raw, repo) {
  const table = dutchGates(raw);
  const level = pathLevel(file, table);
  const maintenance = maintenanceOf(fieldOf(table, 'onderhoud'));
  if (maintenance?.repository.toLowerCase() === repo.toLowerCase()) return level.besluit !== 'agent';
  return (
    level.besluit === 'besluit-pr' ||
    level.schrijven === 'voorReview' ||
    level.schrijven === 'altijdVragen' ||
    migrations(table).some((glob) => globMatch(glob, file)) ||
    CORE_ZONES.some((zone) => file.startsWith(zone))
  );
}

/** A spec path: under a spec directory and ends in `.md` (AC-12). @param {unknown} path */
export function isSpecPath(path) {
  return typeof path === 'string' && path.endsWith('.md') && SPEC_DIRS.some((map) => path.startsWith(map));
}

/** An added or removed line that starts with `status:`; header lines `+++`/`---` do not count. @param {string} patch */
function statusInPatch(patch) {
  return patch.split('\n').some((line) => /^[+-]status:/.test(line));
}

/**
 * Does this file from `pulls/<nr>/files` touch the status line of a spec (AC-12, decision B1)? (a) a `status:` line in
 * the patch, (b) no patch while `changes` is not the number 0, (c) a spec that moves across the boundary of the spec
 * directories.
 * @param {unknown} item @returns {boolean}
 */
export function specStatusTouched(item) {
  const name = fieldOf(item, 'filename');
  const previous = fieldOf(item, 'previous_filename');
  const hasPrevious = typeof previous === 'string' && previous !== '';
  if (hasPrevious && isSpecPath(name) !== isSpecPath(previous)) return true;
  if (!isSpecPath(name) && !(hasPrevious && isSpecPath(previous))) return false;
  const patch = fieldOf(item, 'patch');
  if (typeof patch === 'string') return statusInPatch(patch);
  return fieldOf(item, 'changes') !== 0;
}

/**
 * Who merges a PR that touches this path (AC-13): `eigenaar (modus)` outside mode `niet-kritiek`, `eigenaar` on an owner
 * path, otherwise `hoofdsessie`, for a spec path with ` (statusregel van een spec: eigenaar)`. The repository: the one
 * from `onderhoud` in the template, otherwise none (app). @param {string} path @param {unknown} raw @returns {string}
 */
export function mergedBy(path, raw) {
  const table = dutchGates(raw);
  if (fieldOf(table, 'merge') !== 'niet-kritiek') return 'eigenaar (modus)';
  const repo = maintenanceOf(fieldOf(table, 'onderhoud'))?.repository ?? '';
  if (protectedPath(path, table, repo)) return 'eigenaar';
  return isSpecPath(path) ? 'hoofdsessie (status line of a spec: eigenaar)' : 'hoofdsessie';
}
