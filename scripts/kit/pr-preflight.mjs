// Preflight (spec agent-samenvoegen/AC-17): says before the PR exists who lands the change. It reads the committed
// changes of the branch since the merge base with origin/main, builds items in the shape of `pulls/<nr>/files` and asks
// the same functions as the merge script, which stays leading. The first line is the conclusion, then why. Without a body file it informs and never blocks. It writes nothing and calls no network.
// After the landing lines it prints the factory growth of the committed head (budget-per-pr/AC-7). With the route of
// the PR it also says who lands on ultra (minimum-route/AC-3). With a body file it refuses text that is missing from the PR
// body (spec pr-body-preflight). Usage, from the repository root:
// node scripts/kit/pr-preflight.mjs [lite|full|ultra [<body-file>]]
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathsOf } from '../../rails/hooks/lib/path-table.mjs';
import { briefLines } from './brief-gate.mjs';
import { declaresGrowth, factoryGrowth, growthLines, growthRefused } from './budget.mjs';
import { isSpecPath, readPathTable, mergedBy, specStatusTouched } from './merge-door.mjs';
import { hardReasons, readMode } from './pr-merge.mjs';
import { ROUTES } from './route.mjs';
import { inTemplate } from './template-release.mjs';

const BASE = 'refs/remotes/origin/main';
const NOTHING = 'lands: nothing to land';
const NO_DIFF = 'git diff against origin/main failed';
const DIFF = ['diff', '-M', '--no-ext-diff', '--no-textconv', '--no-color', '--no-relative'];
const STATUS = new Map([
  ['A', 'added'],
  ['D', 'removed'],
  ['R', 'renamed'],
]);

/**
 * @typedef {{ filename: string, previous_filename?: string, status: string, patch?: string, changes?: number }} Item
 */

/** @param {string[]} args @returns {string} */
function git(args) {
  return execFileSync('git', ['--literal-pathspecs', ...args], {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

/** @param {string[]} args @param {string} cause @returns {string} */
function gitOf(args, cause) {
  try {
    return git(args);
  } catch (error) {
    throw new Error(cause, { cause: error });
  }
}

/** The changed files between the merge base and HEAD. @param {string} range @returns {Item[]} */
function changed(range) {
  const fields = gitOf([...DIFF, '--name-status', '-z', range, '--'], NO_DIFF).split('\0');
  /** @type {Item[]} */
  const items = [];
  for (let index = 0; index + 1 < fields.length;) {
    const code = fields[index] ?? '';
    const status = STATUS.get(code.charAt(0)) ?? 'modified';
    const first = fields[index + 1] ?? '';
    if (status === 'renamed') {
      const equal = code === 'R100' ? { changes: 0 } : {};
      items.push({ filename: fields[index + 2] ?? '', previous_filename: first, status, ...equal });
      index += 3;
    } else {
      items.push({ filename: first, status });
      index += 2;
    }
  }
  return items;
}

/**
 * A spec file with its patch from the first hunk on, as GitHub gives it; without a hunk (binary, pure rename) there is no
 * `patch`, and `specStatusTouched` decides on `changes`. Other files need no patch.
 * @param {string} range @param {Item} item @returns {Item}
 */
function withPatch(range, item) {
  const paden = [item.previous_filename, item.filename].filter((path) => path !== undefined);
  if (!paden.some(isSpecPath)) return item;
  const out = gitOf([...DIFF, range, '--', ...paden], NO_DIFF);
  const hunk = out.indexOf('\n@@');
  return hunk === -1 ? item : { ...item, patch: out.slice(hunk + 1) };
}

/** `.kit/floor.json` of origin/main, or null when it is missing or no JSON. @returns {unknown} */
function floorOnMain() {
  try {
    return JSON.parse(git(['show', `${BASE}:.kit/floor.json`]));
  } catch {
    return null;
  }
}

/**
 * The conclusion and the reasons (AC-17). An owner file is an item with an owner path, a touched spec status line or a
 * hard refusal; the hard reasons are printed once, over all items.
 * @param {Item[]} items @param {unknown} table @returns {string[]}
 */
function distribution(items, table) {
  const floor = floorOnMain();
  const judged = items.map((item) => ({
    item,
    paden: [item.previous_filename, item.filename]
      .filter((path) => path !== undefined)
      .filter((path) => mergedBy(path, table) === 'eigenaar'),
    status: specStatusTouched(item),
    hard: hardReasons([item], floor).length > 0,
  }));
  const total = String(items.length);
  const fromOwner = judged.filter(({ paden, status, hard }) => paden.length > 0 || status || hard).length;
  if (fromOwner === 0) return [`lands: the main session (${total} changed files, none for the owner)`];
  return [
    `lands: the owner (${String(fromOwner)} of ${total} changed files)`,
    ...judged.flatMap(({ paden }) => paden.map((path) => `owner path: ${path}`)),
    ...judged.filter(({ status }) => status).map(({ item }) => `spec status line: ${item.filename}`),
    ...hardReasons(items, floor),
  ];
}

/**
 * The lines with what the route adds (minimum-route/AC-3); without an argument the route is unknown.
 * @param {string[]} out @param {string | undefined} route @returns {string[]}
 */
function withRoute(out, route) {
  if (route === undefined) return [...out, 'on route ultra the owner lands it'];
  if (route !== 'ultra') return out;
  if (out[0]?.startsWith('lands: the owner')) return [...out, 'route ultra: the owner lands it'];
  return ['lands: the owner (route ultra)'];
}

/**
 * The lines on stdout; throws when origin/main, the merge base, the path table or a diff cannot be read.
 * @param {string | undefined} route
 */
function lines(route) {
  gitOf(
    ['rev-parse', '--verify', '--quiet', `${BASE}^{commit}`],
    `${BASE} is missing: fetch it with git fetch origin main`,
  );
  const base = gitOf(['merge-base', BASE, 'HEAD'], 'no merge base with origin/main').trim();
  const { table } = readPathTable();
  if (pathsOf(table) === null) throw new Error('.claude/gates.json: paden is missing');
  const range = `${base}..HEAD`;
  const items = changed(range).map((item) => withPatch(range, item));
  if (items.length === 0) return [`${NOTHING} (no committed changes against origin/main)`];
  if (readMode(table) !== 'niet-kritiek') return ['lands: the owner (mode)'];
  return withRoute(distribution(items, table), route);
}

/** A thrown error on one line. @param {unknown} error */
const onOneLine = (error) => (error instanceof Error ? error.message : String(error)).replaceAll(/\s*\n\s*/g, ' ');

/**
 * The growth and agent lines of the committed head; a failed measurement informs and changes nothing else. With a body,
 * growth that it does not declare gives exit 1.
 * @param {string | null} body
 */
function growth(body) {
  // Outside the try: a gates.json that leaves the template open is a fault, not a failed measurement (AC-21).
  const template = body !== null && inTemplate(process.cwd());
  try {
    const measured = factoryGrowth(process.cwd(), 'commit');
    if (measured === null) return;
    const declared = body !== null && declaresGrowth(body);
    const refused = body !== null && growthRefused(measured, template, declared);
    if (refused) process.exitCode = 1;
    // An unknown model or effort too: CI is red on it in the template.
    for (const line of [...growthLines(measured, !refused, declared), ...measured.unknown])
      console.info(`check:budget: ${line}`);
  } catch (error) {
    console.error(`pr-preflight: factory growth not measured: ${onOneLine(error)}`);
  }
}

/** A file of the committed head, or null; `briefLines` has checked the path. @param {string} path */
function fromHead(path) {
  try {
    return git(['cat-file', 'blob', `HEAD:${path}`]);
  } catch {
    return null;
  }
}

/** The lines of `check:brief` on the body, read against the committed head. @param {string} body */
function command(body) {
  const { lines, failed } = briefLines(body, fromHead);
  if (!failed) return void process.stdout.write(lines.join(''));
  process.stderr.write(lines.join(''));
  console.error('pr-preflight: test and spec files are read from the last commit, not from the working tree');
  process.exitCode = 1;
}

/** A thrown error as one line with its source, and exit 1. @param {unknown} error */
function reportError(error) {
  const text = onOneLine(error);
  const named = /^(\.claude\/|refs\/|no merge base|git diff)/.test(text) ? text : `.claude/gates.json: ${text}`;
  console.error(`pr-preflight: ${named}`);
  process.exitCode = 1;
}

/** @param {string | undefined} route @param {string | null} body of the PR, null without a body file */
function report(route, body) {
  let out;
  try {
    out = lines(route);
  } catch (error) {
    return reportError(error);
  }
  for (const line of out) console.info(line);
  // Without committed changes the base of base.mjs can be the parent of main: not the growth of this branch.
  if (out[0]?.startsWith(NOTHING)) return;
  try {
    growth(body);
  } catch (error) {
    reportError(error);
  }
  // A fault in the growth never skips the brief, and one in the brief check keeps its own cause.
  if (body !== null) command(body);
}

/** @param {string | undefined} route @param {string | undefined} file the body file */
function start(route, file) {
  if (file === undefined) return report(route, null);
  let body;
  try {
    body = readFileSync(file, 'utf8');
  } catch {
    console.error(`pr-preflight: ${file}: cannot be read`);
    process.exitCode = 1;
    return;
  }
  report(route, body);
}

const isRoute = (/** @type {string} */ name) => ROUTES.some((route) => route === name);
const [route, file, ...rest] = process.argv.slice(2);
// A body file named like a route is a second route by mistake: it is written as `./full`.
if (rest.length > 0 || (route !== undefined && !isRoute(route)) || (file !== undefined && isRoute(file))) {
  console.error(`pr-preflight: usage: pnpm pr:preflight [${ROUTES.join('|')} [<body-file>]]`);
  process.exitCode = 1;
} else {
  start(route, file);
}
