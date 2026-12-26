// Preflight (spec agent-samenvoegen/AC-17): says before the PR exists who lands the change. It reads the committed
// changes of the branch since the merge base with origin/main, builds items in the shape of `pulls/<nr>/files` and asks
// the same functions as the merge script, which stays leading. The first line is the conclusion, then why. Without a body file it informs and never blocks. It writes nothing, calls no network and does not apply the temporary
// exception. After the landing lines it prints the factory growth of the committed head (budget-per-pr/AC-7). With the route of
// the PR it also says who lands on ultra (minimum-route/AC-3). With a body file it refuses text that is missing from the PR
// body (spec pr-body-preflight). Usage, from the repository root:
// node scripts/kit/pr-preflight.mjs [lite|full|ultra [<body-file>]]
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { padenVan } from '../../rails/hooks/lib/padtabel.mjs';
import { briefLines } from './brief-gate.mjs';
import { declaresGrowth, factoryGrowth, growthLines, growthRefused } from './budget.mjs';
import { isSpecPad, leesPadtabel, mergeDoor, specStatusGeraakt } from './merge-door.mjs';
import { hardeRedenen, leesModus } from './pr-merge.mjs';
import { ROUTES } from './route.mjs';
import { inTemplate } from './template-release.mjs';

const BASE = 'refs/remotes/origin/main';
const NIETS = 'lands: nothing to land';
const GEEN_DIFF = 'git diff against origin/main failed';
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

/** @param {string[]} args @param {string} oorzaak @returns {string} */
function gitOf(args, oorzaak) {
  try {
    return git(args);
  } catch (fout) {
    throw new Error(oorzaak, { cause: fout });
  }
}

/** The changed files between the merge base and HEAD. @param {string} bereik @returns {Item[]} */
function gewijzigd(bereik) {
  const velden = gitOf([...DIFF, '--name-status', '-z', bereik, '--'], GEEN_DIFF).split('\0');
  /** @type {Item[]} */
  const items = [];
  for (let index = 0; index + 1 < velden.length;) {
    const code = velden[index] ?? '';
    const status = STATUS.get(code.charAt(0)) ?? 'modified';
    const eerste = velden[index + 1] ?? '';
    if (status === 'renamed') {
      const gelijk = code === 'R100' ? { changes: 0 } : {};
      items.push({ filename: velden[index + 2] ?? '', previous_filename: eerste, status, ...gelijk });
      index += 3;
    } else {
      items.push({ filename: eerste, status });
      index += 2;
    }
  }
  return items;
}

/**
 * A spec file with its patch from the first hunk on, as GitHub gives it; without a hunk (binary, pure rename) there is no
 * `patch`, and `specStatusGeraakt` decides on `changes`. Other files need no patch.
 * @param {string} bereik @param {Item} item @returns {Item}
 */
function metPatch(bereik, item) {
  const paden = [item.previous_filename, item.filename].filter((pad) => pad !== undefined);
  if (!paden.some(isSpecPad)) return item;
  const uit = gitOf([...DIFF, bereik, '--', ...paden], GEEN_DIFF);
  const hunk = uit.indexOf('\n@@');
  return hunk === -1 ? item : { ...item, patch: uit.slice(hunk + 1) };
}

/** `.kit/floor.json` of origin/main, or null when it is missing or no JSON. @returns {unknown} */
function vloerOpMain() {
  try {
    return JSON.parse(git(['show', `${BASE}:.kit/floor.json`]));
  } catch {
    return null;
  }
}

/**
 * The conclusion and the reasons (AC-17). An owner file is an item with an owner path, a touched spec status line or a
 * hard refusal; the hard reasons are printed once, over all items.
 * @param {Item[]} items @param {unknown} tabel @returns {string[]}
 */
function verdeling(items, tabel) {
  const vloer = vloerOpMain();
  const beoordeeld = items.map((item) => ({
    item,
    paden: [item.previous_filename, item.filename]
      .filter((pad) => pad !== undefined)
      .filter((pad) => mergeDoor(pad, tabel) === 'eigenaar'),
    status: specStatusGeraakt(item),
    hard: hardeRedenen([item], vloer).length > 0,
  }));
  const totaal = String(items.length);
  const vanEigenaar = beoordeeld.filter(({ paden, status, hard }) => paden.length > 0 || status || hard).length;
  if (vanEigenaar === 0) return [`lands: the main session (${totaal} changed files, none for the owner)`];
  return [
    `lands: the owner (${String(vanEigenaar)} of ${totaal} changed files)`,
    ...beoordeeld.flatMap(({ paden }) => paden.map((pad) => `owner path: ${pad}`)),
    ...beoordeeld.filter(({ status }) => status).map(({ item }) => `spec status line: ${item.filename}`),
    ...hardeRedenen(items, vloer),
  ];
}

/**
 * The lines with what the route adds (minimum-route/AC-3); without an argument the route is unknown.
 * @param {string[]} uit @param {string | undefined} route @returns {string[]}
 */
function metRoute(uit, route) {
  if (route === undefined) return [...uit, 'on route ultra the owner lands it'];
  if (route !== 'ultra') return uit;
  if (uit[0]?.startsWith('lands: the owner')) return [...uit, 'route ultra: the owner lands it'];
  return ['lands: the owner (route ultra)'];
}

/**
 * The lines on stdout; throws when origin/main, the merge base, the path table or a diff cannot be read.
 * @param {string | undefined} route
 */
function regels(route) {
  gitOf(
    ['rev-parse', '--verify', '--quiet', `${BASE}^{commit}`],
    `${BASE} is missing: fetch it with git fetch origin main`,
  );
  const basis = gitOf(['merge-base', BASE, 'HEAD'], 'no merge base with origin/main').trim();
  const { tabel } = leesPadtabel();
  if (padenVan(tabel) === null) throw new Error('.claude/gates.json: paden is missing');
  const bereik = `${basis}..HEAD`;
  const items = gewijzigd(bereik).map((item) => metPatch(bereik, item));
  if (items.length === 0) return [`${NIETS} (no committed changes against origin/main)`];
  if (leesModus(tabel) !== 'niet-kritiek') return ['lands: the owner (mode)'];
  return metRoute(verdeling(items, tabel), route);
}

/** A thrown error on one line. @param {unknown} fout */
const opEenRegel = (fout) => (fout instanceof Error ? fout.message : String(fout)).replaceAll(/\s*\n\s*/g, ' ');

/**
 * The growth and agent lines of the committed head; a failed measurement informs and changes nothing else. With a body,
 * growth that it does not declare gives exit 1.
 * @param {string | null} body
 */
function groei(body) {
  // Outside the try: a gates.json that leaves the template open is a fault, not a failed measurement (AC-21).
  const template = body !== null && inTemplate(process.cwd());
  try {
    const gemeten = factoryGrowth(process.cwd(), 'commit');
    if (gemeten === null) return;
    const declared = body !== null && declaresGrowth(body);
    const refused = body !== null && growthRefused(gemeten, template, declared);
    if (refused) process.exitCode = 1;
    // An unknown model or effort too: CI is red on it in the template.
    for (const regel of [...growthLines(gemeten, !refused, declared), ...gemeten.unknown])
      console.info(`check:budget: ${regel}`);
  } catch (fout) {
    console.error(`pr-preflight: factory growth not measured: ${opEenRegel(fout)}`);
  }
}

/** A file of the committed head, or null; `briefLines` has checked the path. @param {string} pad */
function uitHead(pad) {
  try {
    return git(['cat-file', 'blob', `HEAD:${pad}`]);
  } catch {
    return null;
  }
}

/** The lines of `check:brief` on the body, read against the committed head. @param {string} body */
function opdracht(body) {
  const { lines, failed } = briefLines(body, uitHead);
  if (!failed) return void process.stdout.write(lines.join(''));
  process.stderr.write(lines.join(''));
  console.error('pr-preflight: test and spec files are read from the last commit, not from the working tree');
  process.exitCode = 1;
}

/** A thrown error as one line with its source, and exit 1. @param {unknown} fout */
function meldFout(fout) {
  const tekst = opEenRegel(fout);
  const benoemd = /^(\.claude\/|refs\/|no merge base|git diff)/.test(tekst) ? tekst : `.claude/gates.json: ${tekst}`;
  console.error(`pr-preflight: ${benoemd}`);
  process.exitCode = 1;
}

/** @param {string | undefined} route @param {string | null} body of the PR, null without a body file */
function meld(route, body) {
  let uit;
  try {
    uit = regels(route);
  } catch (fout) {
    return meldFout(fout);
  }
  for (const regel of uit) console.info(regel);
  // Without committed changes the base of basis.mjs can be the parent of main: not the growth of this branch.
  if (uit[0]?.startsWith(NIETS)) return;
  try {
    groei(body);
  } catch (fout) {
    meldFout(fout);
  }
  // A fault in the growth never skips the brief, and one in the brief check keeps its own cause.
  if (body !== null) opdracht(body);
}

/** @param {string | undefined} route @param {string | undefined} bestand the body file */
function start(route, bestand) {
  if (bestand === undefined) return meld(route, null);
  let body;
  try {
    body = readFileSync(bestand, 'utf8');
  } catch {
    console.error(`pr-preflight: ${bestand}: cannot be read`);
    process.exitCode = 1;
    return;
  }
  meld(route, body);
}

const isRoute = (/** @type {string} */ name) => ROUTES.some((route) => route === name);
const [route, bestand, ...rest] = process.argv.slice(2);
// A body file named like a route is a second route by mistake: it is written as `./full`.
if (rest.length > 0 || (route !== undefined && !isRoute(route)) || (bestand !== undefined && isRoute(bestand))) {
  console.error(`pr-preflight: usage: pnpm pr:preflight [${ROUTES.join('|')} [<body-file>]]`);
  process.exitCode = 1;
} else {
  start(route, bestand);
}
