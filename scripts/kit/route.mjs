// The work route of a PR (spec minimum-route, ADR 0126): the parsers of the `Route:` line, the lowest allowed route of a
// set of changed paths and the `## Route` of a review package. Shared by `pnpm pr:merge`, `pnpm pr:preflight`,
// `feiten.mjs route` and `reviewpakket.mjs`; so only built-in modules and the path table, and no import of
// `pr-merge.mjs` or `reviewpakket.mjs`. It never gives lite on a failure (AC-9).
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { globMatch, nederlandseGates, padNiveau, SCHRIJVEN, BESLUIT, VLOER } from '../../rails/hooks/lib/padtabel.mjs';
import { KERN_BESTANDEN, vloerBestanden } from './floor.mjs';
import { leesPadtabel } from './merge-door.mjs';
import { veld } from './veld.mjs';

/** @typedef {'lite' | 'full' | 'ultra'} Route */
/** @typedef {{ route: Route, reason: string }} ChosenRoute */

/** @type {readonly Route[]} */
export const ROUTES = Object.freeze(['lite', 'full', 'ultra']);

const COMMENT = /<!--[\s\S]*?(?:-->|$)/g;
// A backtick fence has no backtick after it on the same line, else it is inline code.
const FENCE = /^\s*(`{3,}(?=[^`]*$)|~{3,})/;
const LINE = /^(?:[-*] )?Route:([\s\S]*)$/;
// What only looks like that line (indented, quoted, bold, another list mark or case) counts too, so it cannot hide.
const LOOKS_LIKE = /^[\s>#*_+\-\d.)]*route[\s*_]*:/i;
export const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

/**
 * `<lite|full|ultra>: <reason>` (minimum-route/AC-1); null when it is malformed.
 * @param {string} value @returns {ChosenRoute | null}
 */
export function parseRoute(value) {
  const colon = value.indexOf(':');
  const route = ROUTES.find((name) => name === value.slice(0, colon));
  const reason = value.slice(colon + 1).trim();
  if (colon === -1 || route === undefined) return null;
  if (!/[\p{L}\p{N}]/u.test(reason) || reason === '<reason>' || HIDDEN.test(value)) return null;
  return { route, reason };
}

/** The lines of a description outside HTML comments and then outside code fences, both also unclosed. @param {string} body */
export function visibleLines(body) {
  let fence = '';
  return body
    .replace(COMMENT, '')
    .split(/\r\n|\r|\n/)
    .filter((line) => {
      if (fence === '') {
        fence = FENCE.exec(line)?.[1] ?? '';
        return fence === '';
      }
      // Closed by at least as many of the same character, with nothing else on the line.
      const end = line.trim();
      if (end.startsWith(fence) && end === end.charAt(0).repeat(end.length)) fence = '';
      return false;
    });
}

/**
 * The `Route:` line of a PR description (minimum-route/AC-1): the route, or why there is none.
 * @param {string} body @returns {ChosenRoute | { problem: 'missing' | 'malformed' | 'double' }}
 */
export function routeLine(body) {
  const [line, ...others] = visibleLines(body).filter((text) => LOOKS_LIKE.test(text));
  if (line === undefined) return { problem: 'missing' };
  if (others.length > 0) return { problem: 'double' };
  const value = LINE.exec(line)?.[1];
  return (value === undefined ? null : parseRoute(value.trim())) ?? { problem: 'malformed' };
}

/** Whether route `a` is lower than route `b`. @param {Route} a @param {Route} b */
export const isLower = (a, b) => ROUTES.indexOf(a) < ROUTES.indexOf(b);

/** @typedef {{ path: string, inBase: boolean }} Change */
/** @typedef {{ path: string, route: Route, reason: string }} Raise */
/** @typedef {{ text: string, paths: string[] }} Judge */
/** @typedef {{ route: Route, raises: Raise[], judge: Judge[] }} Minimum */
/** @typedef {{ tabel: unknown, floor: ReadonlySet<string>, migraties: string[], architect: string[], testpaden: string[], code: boolean }} Rules */

const STARTER = 'starter/';

/**
 * What only a reader can decide (AC-7): the text, the routes of the whole at which it shows, and when a path gets it.
 * @typedef {{ md: boolean, test: boolean, write: string, decision: string, ownRow: boolean }} Facts
 * @type {readonly { text: string, routes: readonly Route[], holds: (facts: Facts) => boolean }[]}
 */
const JUDGE = [
  {
    text: 'ultra when it changes a rule about roles, review or rights',
    routes: ['full'],
    holds: (f) => f.md && f.write === 'voorReview',
  },
  { text: 'ultra when it weakens a check', routes: ['full'], holds: (f) => !f.md && f.write === 'voorReview' },
  {
    text: 'ultra when it changes auth, a right or data isolation, not lite when it changes a contract',
    routes: ['lite', 'full'],
    holds: (f) => !f.md && !f.test && f.decision === 'eigenaar' && belowReview(f.write),
  },
  {
    text: 'not lite when it changes a decision or instruction',
    routes: ['lite'],
    holds: (f) => f.md && f.ownRow && f.decision === 'eigenaar' && belowReview(f.write),
  },
];

/** @param {string} write */
const belowReview = (write) => SCHRIJVEN.findIndex((level) => level === write) < SCHRIJVEN.indexOf('voorReview');

/** A glob list under `keys` of the path table; missing or another shape throws: without `migraties` a changed migration would weigh too little. @param {unknown} tabel @param {...string} keys */
function globList(tabel, ...keys) {
  const list = keys.reduce((value, key) => veld(value, key), tabel);
  if (!Array.isArray(list) || !list.every((glob) => typeof glob === 'string'))
    throw new Error(`.claude/gates.json: ${keys.join('.')} is not a list`);
  return list;
}

/** Why a path is no plain path from the repo root, or null. @param {string} file */
function pathError(file) {
  if (file === '') return 'is empty';
  if (path.isAbsolute(file)) return 'is absolute';
  if (file.startsWith('-')) return 'starts with -';
  if (file.includes('\\')) return 'holds a backslash';
  if (HIDDEN.test(file)) return 'holds a control or invisible character';
  return file.split('/').some((part) => ['', '.', '..'].includes(part)) ? 'has an empty, . or .. segment' : null;
}

/** The reasons of the ultra rows that hold for one path (spec "Rules per path"). */
function ultraReasons(/** @type {Change} */ change, /** @type {Rules} */ rules) {
  const file = change.path;
  const { schrijven, besluit, bronnen } = padNiveau(file, rules.tabel);
  const migrations = rules.migraties.filter((glob) => globMatch(glob, file));
  const adr = rules.architect.filter((glob) => glob.split('/').includes('adr') && globMatch(glob, file));
  // Its row always says altijdVragen: a lower level means the table was loosened.
  const floored = schrijven === 'altijdVragen' ? [] : VLOER.filter((glob) => globMatch(glob, file));
  return [
    ...(rules.floor.has(file) ? ['floor file'] : []),
    ...(KERN_BESTANDEN.has(file) ? ['git hooks'] : []),
    ...(schrijven === 'altijdVragen' ? [`write altijdVragen (${bronnen.schrijven.join(', ')})`] : []),
    ...(floored.length > 0 ? [`floor of the path table (${floored.join(', ')})`] : []),
    ...(besluit === 'besluit-pr' ? [`decision besluit-pr (${bronnen.besluit.join(', ')})`] : []),
    ...(change.inBase && migrations.length > 0 ? [`existing migration (${migrations.join(', ')})`] : []),
    ...(rules.code && adr.length > 0 ? [`ADR with code (${adr.join(', ')})`] : []),
  ];
}

/** The reasons of the full rows that hold for one path. */
function fullReasons(/** @type {Change} */ change, /** @type {Rules} */ rules) {
  const file = change.path;
  const { schrijven, bronnen } = padNiveau(file, rules.tabel);
  const specs = rules.architect.filter((glob) => globMatch(glob, file));
  const migrations = rules.migraties.filter((glob) => globMatch(glob, file));
  const unknown = [...bronnen.schrijven, ...bronnen.besluit].every((source) => source === 'standaard');
  return [
    ...(schrijven === 'voorReview' ? [`write voorReview (${bronnen.schrijven.join(', ')})`] : []),
    ...(specs.length > 0 ? [`spec or ADR (${specs.join(', ')})`] : []),
    ...(!change.inBase && migrations.length > 0 ? [`new migration (${migrations.join(', ')})`] : []),
    ...(unknown ? ['unknown path (no row in the path table)'] : []),
  ];
}

/** @returns {{ route: Route, reason: string }} */
function levelOf(/** @type {Change} */ change, /** @type {Rules} */ rules) {
  const ultra = ultraReasons(change, rules);
  if (ultra.length > 0) return { route: 'ultra', reason: ultra.join(', ') };
  const full = fullReasons(change, rules);
  return full.length > 0 ? { route: 'full', reason: full.join(', ') } : { route: 'lite', reason: '' };
}

/** A path under `starter/` also counts as the place it gets in an app; that one first, so it names a tie. @param {string} file */
const placesOf = (file) => (file.startsWith(STARTER) ? [file.slice(STARTER.length), file] : [file]);

/** The level of a path: the strictest of its places. @returns {Raise} */
function raiseOf(/** @type {Change} */ change, /** @type {Rules} */ rules) {
  const levels = placesOf(change.path).map((file) => levelOf({ ...change, path: file }, rules));
  const strictest = levels.reduce((best, next) => (isLower(best.route, next.route) ? next : best));
  return { path: change.path, ...strictest };
}

/** What the judge lines read of a path, per column the strictest of its places. @returns {Facts} */
function factsOf(/** @type {string} */ file, /** @type {Rules} */ rules) {
  const places = placesOf(file);
  const levels = places.map((place) => padNiveau(place, rules.tabel));
  const write = Math.max(...levels.map((level) => SCHRIJVEN.indexOf(level.schrijven)));
  const decision = Math.max(...levels.map((level) => BESLUIT.indexOf(level.besluit)));
  return {
    md: file.endsWith('.md'),
    test: places.some((place) => rules.testpaden.some((glob) => globMatch(glob, place))),
    write: SCHRIJVEN[write] ?? 'altijdVragen',
    decision: BESLUIT[decision] ?? 'besluit-pr',
    ownRow: levels.some((level) => level.besluit === 'eigenaar' && !level.bronnen.besluit.includes('standaard')),
  };
}

/** The paths once each, in input order; throws on an empty list and on a path that is none. */
function uniqueChanges(/** @type {readonly Change[]} */ changes) {
  if (changes.length === 0) throw new Error('no path');
  /** @type {Map<string, Change>} */
  const unique = new Map();
  for (const { path: file, inBase } of changes) {
    const wrong = pathError(file);
    if (wrong !== null) throw new Error(`path ${JSON.stringify(file)} ${wrong}`);
    unique.set(file, { path: file, inBase: inBase || (unique.get(file)?.inBase ?? false) });
  }
  return [...unique.values()];
}

/**
 * The lowest allowed route of a set of changed paths, with why and with what only a reader can judge (minimum-route/AC-6 and
 * AC-7). Pure; throws on an unreadable path table or floor list, and on an empty list.
 * @param {readonly Change[]} changes @param {{ table: unknown, floor: unknown }} lists the merged path table and `.kit/floor.json`
 * @returns {Minimum}
 */
export function minimumRoute(changes, { table: given, floor }) {
  const list = uniqueChanges(changes);
  const tabel = nederlandseGates(given);
  /** @type {Rules} */
  const rules = {
    tabel,
    floor: vloerBestanden(floor),
    migraties: globList(tabel, 'migraties'),
    architect: globList(tabel, 'schrijfrecht', 'architect'),
    testpaden: globList(tabel, 'testpaden'),
    code: list.some((change) => !change.path.endsWith('.md')),
  };
  const all = list.map((change) => raiseOf(change, rules));
  const route = all.reduce((best, { route: next }) => (isLower(best, next) ? next : best), ROUTES[0] ?? 'ultra');
  const facts = list.map((change) => ({ path: change.path, ...factsOf(change.path, rules) }));
  const judge = JUDGE.filter((line) => line.routes.includes(route)).map((line) => ({
    text: line.text,
    paths: facts.filter(line.holds).map((fact) => fact.path),
  }));
  return {
    route,
    raises: all.filter((raise) => raise.route !== 'lite'),
    judge: judge.filter((l) => l.paths.length > 0),
  };
}

const NOT_IN_A_PATH =
  'not in a path: check the risk list of R-WORK-04 (auth, rights, RLS, money, concurrency, existing rows, dependency, trust boundary, security, hard recovery); in doubt the higher route';
const WAY_DOWN =
  'way down: only a small text change that alters no rule, decision, right or instruction, or a PR that only moves pins, no major (R-WORK-03); say so in the route line, the reviewer checks it';

/** One line of output, whatever a file name, glob or error message holds. @param {string} text */
const oneLine = (text) => text.replace(new RegExp(HIDDEN, 'gu'), ' ');

/** The output lines of the script (minimum-route/AC-8), the conclusion first. @param {Minimum} minimum @returns {string[]} */
export function routeLines(minimum) {
  return [
    `minimum route: ${minimum.route}`,
    ...minimum.raises.map((raise) => `${raise.route}: ${raise.path}: ${raise.reason}`),
    ...minimum.judge.map((line) => `judge: ${line.text}: ${line.paths.join(', ')}`),
    NOT_IN_A_PATH,
    ...(minimum.route === 'lite' ? [] : [WAY_DOWN]),
  ].map(oneLine);
}

/** The path table and floor list of the worktree. @param {string} root */
function listsOf(root) {
  /** @type {unknown} */
  const floor = JSON.parse(readFileSync(path.join(root, '.kit/floor.json'), 'utf8'));
  return { table: leesPadtabel(root).tabel, floor };
}

/** @param {string} root @param {readonly string[]} args */
function git(root, args) {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: 256 * 1024 * 1024,
  });
}

/** @param {string} root @param {string} head */
const mergeBase = (root, head) => git(root, ['merge-base', 'refs/remotes/origin/main', head]).trim();

/** Whether the path is in the merge base with origin/main; when git cannot tell, it counts as there (AC-8). */
function inMergeBase(/** @type {string} */ root, /** @type {string} */ file) {
  try {
    const args = ['--literal-pathspecs', 'ls-tree', '-z', '--name-only', mergeBase(root, 'HEAD'), '--', file];
    return git(root, args) !== '';
  } catch {
    return true;
  }
}

/** The changes of `head` since the merge base: a rename is its old path and its new one. @returns {Change[]} */
function branchChanges(/** @type {string} */ root, /** @type {string} */ head) {
  const args = ['diff', '--name-status', '--no-renames', '-z', mergeBase(root, head), head, '--'];
  const fields = git(root, args).split('\0').slice(0, -1);
  if (fields.length % 2 !== 0) throw new Error('git diff cannot be read');
  return fields.flatMap((status, i) => (i % 2 === 0 ? [{ path: fields[i + 1] ?? '', inBase: status !== 'A' }] : []));
}

/** @param {unknown} error */
const causeOf = (error) => oneLine(error instanceof Error ? error.message : String(error));

/**
 * The lines for the whole branch up to `head` (minimum-route/AC-11); a failure is `ultra` with its cause, never a throw.
 * @param {string} root @param {string} head @returns {{ route: Route, lines: string[] }}
 */
export function branchMinimum(root, head) {
  try {
    const minimum = minimumRoute(branchChanges(root, head), listsOf(root));
    return { route: minimum.route, lines: routeLines(minimum) };
  } catch (error) {
    return { route: 'ultra', lines: [`minimum route: ultra (${causeOf(error)})`] };
  }
}

/** A path as typed on the command line: no glob and no directory (AC-9). @param {string} root @param {string} file */
function argumentChange(root, file) {
  const wrong = pathError(file) ?? (/[*?[\]{}]/.test(file) ? 'holds a glob character' : null);
  if (wrong !== null) throw new Error(`path ${JSON.stringify(file)} ${wrong}`);
  if (statSync(path.join(root, file), { throwIfNoEntry: false })?.isDirectory() === true)
    throw new Error(`path ${JSON.stringify(file)} is a directory`);
  return { path: file, inBase: inMergeBase(root, file) };
}

/**
 * `feiten.mjs route <path>...` (minimum-route/AC-8 and AC-9). Never throws.
 * @param {readonly string[]} files @param {string} [root] @returns {{ code: number, stdout: string, stderr: string }}
 */
export function routeCommand(files, root = '.') {
  try {
    const changes = files.map((file) => argumentChange(root, file));
    const lines = routeLines(minimumRoute(changes, listsOf(root)));
    return { code: 0, stdout: `${lines.join('\n')}\n`, stderr: '' };
  } catch (error) {
    return { code: 1, stdout: 'minimum route: ultra\n', stderr: `feiten route: ${causeOf(error)}\n` };
  }
}

/**
 * The reviewed and the minimum route in the `## Route` of a review package; null where the section does not name one. The
 * script writes both lines before any text of the PR, so the first of each counts.
 * @param {string} text @returns {{ chosen: Route | null, minimum: Route | null }}
 */
export function packagedRoute(text) {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => line.trimEnd() === '## Route');
  const after = start === -1 ? [] : lines.slice(start + 1);
  const end = after.findIndex((line) => line.startsWith('## '));
  const section = end === -1 ? after : after.slice(0, end);
  const chosen = section.find((line) => line.startsWith('Chosen: '));
  const minimum = section.find((line) => line.startsWith('minimum route: '));
  const named = /^minimum route: (lite|full|ultra)(?: \(.*\))?$/.exec(minimum?.trimEnd() ?? '')?.[1];
  return {
    chosen: parseRoute(chosen?.slice('Chosen: '.length) ?? '')?.route ?? null,
    minimum: ROUTES.find((route) => route === named) ?? null,
  };
}
