// Preflight (spec agent-samenvoegen/AC-17): says before the PR exists who lands the change. It reads the committed
// changes of the branch since the merge base with origin/main, builds items in the shape of `pulls/<nr>/files` and asks
// the same functions as the merge script, which stays leading. The first line is the conclusion, then why. It informs and never blocks, writes nothing, calls no network and does not apply the temporary
// exception. After the landing lines it prints the factory growth of the committed head (budget-per-pr/AC-7). With the route of
// the PR it also says who lands on ultra (minimum-route/AC-3). Usage, from the repository root:
// node scripts/kit/pr-preflight.mjs [lite|full|ultra]
import { execFileSync } from 'node:child_process';
import { padenVan } from '../../rails/hooks/lib/padtabel.mjs';
import { factoryGrowth, growthLines } from './budget.mjs';
import { isSpecPad, leesPadtabel, mergeDoor, specStatusGeraakt } from './merge-door.mjs';
import { hardeRedenen, leesModus } from './pr-merge.mjs';
import { ROUTES } from './route.mjs';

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

/** The growth and agent lines of the committed head; a failed measurement informs and changes nothing else. */
function groei() {
  try {
    const gemeten = factoryGrowth(process.cwd(), 'commit');
    // An unknown model or effort too: CI is red on it in the template.
    const regels = gemeten === null ? [] : [...growthLines(gemeten, true), ...gemeten.unknown];
    for (const regel of regels) console.info(`check:budget: ${regel}`);
  } catch (fout) {
    console.error(`pr-preflight: factory growth not measured: ${opEenRegel(fout)}`);
  }
}

/** @param {string | undefined} route */
function meld(route) {
  try {
    const uit = regels(route);
    for (const regel of uit) console.info(regel);
    // Without committed changes the base of basis.mjs can be the parent of main: not the growth of this branch.
    if (!uit[0]?.startsWith(NIETS)) groei();
  } catch (fout) {
    const tekst = opEenRegel(fout);
    const benoemd = /^(\.claude\/|refs\/|no merge base|git diff)/.test(tekst) ? tekst : `.claude/gates.json: ${tekst}`;
    console.error(`pr-preflight: ${benoemd}`);
    process.exitCode = 1;
  }
}

const [route, ...rest] = process.argv.slice(2);
if (rest.length > 0 || (route !== undefined && !ROUTES.some((name) => name === route))) {
  console.error(`pr-preflight: usage: pnpm pr:preflight [${ROUTES.join('|')}]`);
  process.exitCode = 1;
} else {
  meld(route);
}
