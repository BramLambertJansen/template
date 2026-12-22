// Preflight (spec agent-samenvoegen/AC-17): says before the PR exists what the owner must land. It reads the committed
// changes of the branch since the merge base with origin/main, builds items in the shape of `pulls/<nr>/files` and asks
// the same functions as the merge script, which stays leading. It writes nothing, calls no network and does not apply
// the temporary exception. Usage, from the repository root: node scripts/kit/pr-preflight.mjs
import { execFileSync } from 'node:child_process';
import { padenVan } from '../../rails/hooks/lib/padtabel.mjs';
import { isSpecPad, leesPadtabel, mergeDoor, specStatusGeraakt } from './merge-door.mjs';
import { hardeRedenen, leesModus } from './pr-merge.mjs';

const BASE = 'refs/remotes/origin/main';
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

/** The lines for the owner; throws when origin/main, the merge base or the path table cannot be read. */
function regels() {
  gitOf(
    ['rev-parse', '--verify', '--quiet', `${BASE}^{commit}`],
    `${BASE} is missing: fetch it with git fetch origin main`,
  );
  const basis = gitOf(['merge-base', BASE, 'HEAD'], 'no merge base with origin/main').trim();
  const { tabel } = leesPadtabel();
  if (padenVan(tabel) === null) throw new Error('.claude/gates.json: paden is missing');
  const bereik = `${basis}..HEAD`;
  const items = gewijzigd(bereik).map((item) => metPatch(bereik, item));
  if (items.length === 0) return [];
  if (leesModus(tabel) !== 'niet-kritiek') return ['merge eigenaar (modus)'];
  const paden = new Set(items.flatMap((item) => [item.previous_filename, item.filename]));
  return [
    ...[...paden]
      .filter((pad) => pad !== undefined)
      .filter((pad) => mergeDoor(pad, tabel) === 'eigenaar')
      .map((pad) => `${pad}: merge eigenaar`),
    ...items.filter(specStatusGeraakt).map((item) => `${item.filename}: status line of a spec: eigenaar`),
    ...hardeRedenen(items, vloerOpMain()),
  ];
}

try {
  for (const regel of regels()) console.info(regel);
} catch (fout) {
  const tekst = (fout instanceof Error ? fout.message : String(fout)).replaceAll(/\s*\n\s*/g, ' ');
  const benoemd = /^(\.claude\/|refs\/|no merge base|git diff)/.test(tekst) ? tekst : `.claude/gates.json: ${tekst}`;
  console.error(`pr-preflight: ${benoemd}`);
  process.exitCode = 1;
}
