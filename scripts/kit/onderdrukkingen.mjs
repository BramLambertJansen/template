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
import { vergelijkingsbasis } from './basis.mjs';

/** @typedef {{ key: string, message: string }} Violation */
/** @typedef {Map<string, Map<string, number>>} Onderdrukkingen file → lint rule → count */

export const BESTAND = 'eslint-suppressions.json';
const SPEC = 'spec onderdrukkingen-ratchet';

/**
 * Reads `eslint-suppressions.json` (AC-3): null text is an empty file; otherwise an error per invalid place.
 * @param {string | null} tekst @returns {{ onderdrukkingen: Onderdrukkingen, fouten: string[] }}
 */
export function leesOnderdrukkingen(tekst) {
  /** @type {Onderdrukkingen} */
  const onderdrukkingen = new Map();
  if (tekst === null) return { onderdrukkingen, fouten: [] };
  /** @type {unknown} */
  let data;
  try {
    data = JSON.parse(tekst);
  } catch {
    return { onderdrukkingen, fouten: ['geen geldige JSON'] };
  }
  if (!isObject(data)) return { onderdrukkingen, fouten: ['geen object'] };
  /** @type {string[]} */
  const fouten = [];
  for (const [bestand, regels] of Object.entries(data)) {
    if (!isObject(regels)) {
      fouten.push(`${bestand}: geen object`);
      continue;
    }
    /** @type {Map<string, number>} */
    const perRegel = new Map();
    for (const [regel, waarde] of Object.entries(regels)) {
      const count = isObject(waarde) ? waarde['count'] : undefined;
      if (typeof count === 'number' && Number.isInteger(count) && count >= 0) perRegel.set(regel, count);
      else fouten.push(`${bestand} → ${regel}: count is geen geheel getal ≥ 0`);
    }
    onderdrukkingen.set(bestand, perRegel);
  }
  return { onderdrukkingen, fouten };
}

/** @param {unknown} waarde @returns {waarde is Record<string, unknown>} */
const isObject = (waarde) => typeof waarde === 'object' && waarde !== null && !Array.isArray(waarde);

/** Sum per lint rule over all files (AC-1). @param {Onderdrukkingen} onderdrukkingen */
export function somPerRegel(onderdrukkingen) {
  /** @type {Map<string, number>} */
  const som = new Map();
  for (const perRegel of onderdrukkingen.values())
    for (const [regel, aantal] of perRegel) som.set(regel, (som.get(regel) ?? 0) + aantal);
  return som;
}

/** Whether the base is invalid (AC-3). @param {string | null | undefined} basis */
const basisOngeldig = (basis) => typeof basis === 'string' && leesOnderdrukkingen(basis).fouten.length > 0;

/** @param {string} detail @param {string} message @returns {Violation} */
const fout = (detail, message) => ({ key: `onderdrukkingen:${detail}`, message: `${message} (${SPEC})` });

// Known limit (delta review of #457): the name counts anywhere in the text, also in a comment or a notice. A name that
// only turns up new that way turns the suppressions of that rule into a notice; the limit there is the owner review of
// eslint.config.js (gate path). A name that already occurred as text on the base never counts as introduced: that fails safe.
/** Whether the lint rule is in the config. `rails/x` as `'x'`, others with their full name. @param {string} regel @param {string} config */
function inConfig(regel, config) {
  const naam = regel.startsWith('rails/') ? regel.slice('rails/'.length) : regel;
  return [`'${naam}'`, `"${naam}"`, `\`${naam}\``].some((vorm) => config.includes(vorm));
}

/**
 * Whether this PR introduces the lint rule (AC-2): its name is in the config now and not on the base.
 * @param {string} regel @param {{ basis: string, nu: string }} config
 */
export const ingevoerd = (regel, config) => inConfig(regel, config.nu) && !inConfig(regel, config.basis);

/**
 * @typedef {{ basis: string | null | undefined, nu: string | null, hernoemd?: ReadonlyMap<string, string>,
 *   config?: { basis: string, nu: string } }} Invoer
 * `basis` undefined: no merge-base; null: the file was missing there. `hernoemd`: new path → old path according to git.
 */

/**
 * Violations (AC-1, AC-2, AC-3): an invalid file in the worktree, or a pair (file, lint rule) that rises.
 * @param {Invoer} invoer @returns {Violation[]}
 */
export function onderdrukkingViolations({ basis, nu, hernoemd = new Map(), config = { basis: '', nu: '' } }) {
  const huidig = leesOnderdrukkingen(nu);
  const vorm = huidig.fouten.map((tekst) => fout(`vorm:${tekst}`, `${BESTAND}: ${tekst}`));
  // Without a base or with an invalid one it does not compare (AC-3); in CI `onderdrukkingenUitGit` makes that red.
  if (basis === undefined || basisOngeldig(basis)) return vorm;
  const toen = leesOnderdrukkingen(basis).onderdrukkingen;
  /** @param {string} bestand @param {string} regel */
  const toegestaan = (bestand, regel) =>
    toen.get(bestand)?.get(regel) ?? toen.get(hernoemd.get(bestand) ?? '')?.get(regel) ?? 0;
  const stijging = [...huidig.onderdrukkingen].flatMap(([bestand, perRegel]) =>
    [...perRegel]
      .filter(([regel, aantal]) => aantal > toegestaan(bestand, regel) && !ingevoerd(regel, config))
      .map(([regel, aantal]) =>
        fout(
          `groei:${regel}:${bestand}`,
          `${BESTAND}: ${bestand} → ${regel} van ${String(toegestaan(bestand, regel))} naar ${String(aantal)}; los de nieuwe overtreding op in plaats van haar te onderdrukken. Komt nooit in .kit/baseline.json`,
        ),
      ),
  );
  return [...vorm, ...stijging];
}

/**
 * Notices (AC-2, AC-4): introduced lint rules, the state per lint rule and the suppressions in changed files.
 * @param {{ basis: string | null, nu: string | null, gewijzigd: readonly string[], config?: { basis: string, nu: string } }} invoer
 * @returns {string[]}
 */
export function onderdrukkingMeldingen({ basis, nu, gewijzigd, config = { basis: '', nu: '' } }) {
  const huidig = leesOnderdrukkingen(nu).onderdrukkingen;
  const toen = somPerRegel(leesOnderdrukkingen(basis).onderdrukkingen);
  const som = somPerRegel(huidig);
  const nieuw = [...som]
    .filter(([regel, aantal]) => aantal > (toen.get(regel) ?? 0) && ingevoerd(regel, config))
    .map(
      ([regel, aantal]) =>
        `let op: ${BESTAND}: deze PR voert lintregel ${regel} in met ${String(aantal)} onderdrukkingen; noem ze per bestand in de PR (onderdrukkingen-ratchet/AC-2)`,
    );
  const stand = [...new Set([...som.keys(), ...toen.keys()])]
    .sort((a, b) => a.localeCompare(b))
    .map((regel) => `${regel} ${String(som.get(regel) ?? 0)} (basis ${String(toen.get(regel) ?? 0)})`);
  const opruimbaar = gewijzigd.flatMap((bestand) =>
    [...(huidig.get(bestand) ?? new Map())]
      .filter(([, aantal]) => aantal > 0)
      .map(([regel, aantal]) => `${bestand}: ${String(aantal)}× ${regel}`),
  );
  return [
    ...nieuw,
    ...(stand.length > 0 ? [`${BESTAND}: ${stand.join(', ')}; doel per lintregel in docs/roadmap.md`] : []),
    ...(opruimbaar.length > 0
      ? [`${BESTAND}: deze PR raakt bestanden met onderdrukkingen, ruim ze op als het kan: ${opruimbaar.join('; ')}`]
      : []),
  ];
}

/** @param {string} root @param {readonly string[]} args @returns {string | null} */
function git(root, args) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : null;
}

const CONFIG = 'eslint.config.js';

/** Renames according to `git diff -M --name-status -z`: new path → old path. @param {string} uit */
export function leesHernoemingen(uit) {
  /** @type {Map<string, string>} */
  const hernoemd = new Map();
  const delen = uit.split('\0');
  for (let i = 0; i < delen.length; i += 1) {
    const status = delen[i] ?? '';
    if (/^[RC]\d*$/.test(status)) {
      if (status.startsWith('R')) hernoemd.set(delen[i + 2] ?? '', delen[i + 1] ?? '');
      i += 2;
    } else if (status !== '') i += 1;
  }
  return hernoemd;
}

/** @param {string} root @param {string} file */
const lees = (root, file) => (existsSync(path.join(root, file)) ? readFileSync(path.join(root, file), 'utf8') : null);

/**
 * The state from git: the text on the merge-base (undefined without a merge-base, null when the file was missing there), in
 * the worktree, the renames and the changed files against the base, and the config in both places.
 * @param {string} root
 */
function uitGit(root) {
  const { basis, fout } = vergelijkingsbasis(root);
  const nu = lees(root, BESTAND);
  const configNu = lees(root, CONFIG) ?? '';
  if (basis === null)
    return { basis: undefined, fout, nu, gewijzigd: [], hernoemd: new Map(), config: { basis: '', nu: configNu } };
  const gewijzigd = (git(root, ['diff', '--name-only', '-z', basis]) ?? '').split('\0').filter((f) => f !== '');
  const hernoemd = leesHernoemingen(git(root, ['diff', '-M', '--name-status', '-z', basis]) ?? '');
  // No config on the base: then nothing counts as introduced (AC-2), otherwise every rule would become a notice.
  const config = { basis: git(root, ['show', `${basis}:${CONFIG}`]) ?? configNu, nu: configNu };
  return { basis: git(root, ['show', `${basis}:${BESTAND}`]), fout, nu, gewijzigd, hernoemd, config };
}

/**
 * Strict channel of `pnpm ratchet` (AC-1 to AC-3); without a base red, locally and in CI (spec gate-basis); with an
 * invalid base red only in CI (`GITHUB_ACTIONS`).
 * @param {string} root @param {boolean} inCi @returns {Violation[]}
 */
export function onderdrukkingenUitGit(root, inCi) {
  const stand = uitGit(root);
  // Without a base red locally and in CI (spec gate-basis); an invalid file on the base only in CI (AC-3).
  const geenBasis = stand.fout === null ? [] : [fout('geen-basis', `de ratchet op ${BESTAND}: ${stand.fout}`)];
  const ongeldig = basisOngeldig(stand.basis)
    ? [fout('ongeldige-basis', `${BESTAND} op de merge-base is ongeldig; de ratchet toetst niets`)]
    : [];
  return [...geenBasis, ...(inCi ? ongeldig : []), ...onderdrukkingViolations(stand)];
}

/** Notices for `pnpm ratchet` (AC-2, AC-3, AC-4). @param {string} root @returns {string[]} */
export function onderdrukkingMeldingenUitGit(root) {
  const stand = uitGit(root);
  if (stand.basis === undefined) return [];
  return [
    ...(basisOngeldig(stand.basis)
      ? [`let op: ${BESTAND} op de merge-base is ongeldig; de ratchet toetst niets (onderdrukkingen-ratchet/AC-3)`]
      : []),
    ...onderdrukkingMeldingen(stand),
  ];
}

// Run on its own this file would report nothing and end with 0; only the ratchet calls the check (lesson #752).
// So no silent green: point to the gate, like check-docs.mjs.
if (import.meta.main) {
  console.error('✗ onderdrukkingen draait alleen via de ratchet: gebruik `pnpm ratchet`.');
  process.exitCode = 1;
}
