// CODEOWNERS from the path table (ADR 0089 point 2, spec templateregime AC-3): `.github/CODEOWNERS` is generated from
// `paden` in `.claude/gates.json`, extended with the optional app file `.claude/gates.app.json` (spec app-padtabel,
// `samengevoegd`). GitHub lets the last matching pattern win, the path table the strictest row; so first
// `* @<eigenaar>`, then every glob with decision `agent` without an owner, then every glob with another decision with the
// owner. That way a path has no owner exactly when the path table gives the decision `agent`. The decision per row comes
// from `rijNiveau` (rails/hooks/lib/padtabel.mjs): a row with only `schrijven` counts as `eigenaar`, an unreadable one as
// the strictest. check-docs requires the file to equal `codeownersTekst` for the first handle of `goedkeurders`.
// Usage: node scripts/kit/codeowners.mjs [--schrijf]   (without option: the text on stdout; --schrijf: to .github/CODEOWNERS)
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  APP_BESTAND,
  OUDE_VORM_ZONDER_PADEN,
  appGlobs as globsUitApp,
  nederlandseGates,
  padenVan,
  rijNiveau,
  samengevoegd,
} from '../../rails/hooks/lib/padtabel.mjs';

export const CODEOWNERS = '.github/CODEOWNERS';
export const HERSTEL = 'node scripts/kit/codeowners.mjs --schrijf';

const KOP = [
  '# Gegenereerd uit de padtabel `paden` in .claude/gates.json en .claude/gates.app.json (ADR 0089, scripts/kit/codeowners.mjs);',
  '# bewerk dit bestand niet.',
  '# Het laatste passende patroon wint: eerst alles van de eigenaar, dan de paden met besluit `agent` zonder eigenaar, dan elk',
  '# pad met een ander besluit weer met de eigenaar. De eigenaar is de eerste handle uit `goedkeurders`.',
  `# Bijwerken na een wijziging van de padtabel of de handle: ${HERSTEL}`,
];

/**
 * Why GitHub reads a glob differently from the path table (`globMatch`), or null. Such a glob does not go into
 * CODEOWNERS: the file would then protect something other than the path table says.
 * @param {string} glob
 * @returns {string | null}
 */
function afwijkendeVorm(glob) {
  if (glob.split('/').some((segment) => segment.includes('**') && segment !== '**'))
    return '`**` midden in een segment';
  if (/[[\]]/.test(glob)) return '`[` of `]` (GitHub kent geen tekenklassen)';
  if (/\s/.test(glob)) return 'een spatie (scheidt in CODEOWNERS het patroon van de eigenaar)';
  return glob.startsWith('#') ? '`#` vooraan (commentaar in CODEOWNERS)' : null;
}

/**
 * A glob from the path table as a CODEOWNERS pattern: `**\/…` stays as it is (any depth), `X/**` becomes the directory
 * `/X/`, everything else gets a leading `/` (only from the root, like the path table).
 * Throws on a form that GitHub reads differently (`afwijkendeVorm`), with the file where the glob is.
 * @param {string} glob
 * @param {string} bestand
 */
function patroon(glob, bestand) {
  const reden = afwijkendeVorm(glob);
  if (reden !== null)
    throw new Error(`${bestand}: paden.${glob}: ${reden} leest GitHub anders dan de padtabel; kies een andere glob`);
  if (glob.startsWith('**/')) return glob;
  return glob.endsWith('/**') ? `/${glob.slice(0, -2)}` : `/${glob}`;
}

/**
 * The first handle of `goedkeurders` (or `approvers`), without `@`; null when it is missing.
 * @param {unknown} gates the parsed gates.json
 * @returns {string | null}
 */
export function eersteGoedkeurder(gates) {
  const nederlands = nederlandseGates(gates);
  const lijst =
    typeof nederlands === 'object' && nederlands !== null
      ? Object.entries(nederlands).find(([k]) => k === 'goedkeurders')?.[1]
      : null;
  const eerste = Array.isArray(lijst) ? lijst.find(() => true) : undefined;
  return typeof eerste === 'string' && eerste.replace(/^@/, '') !== '' ? eerste.replace(/^@/, '') : null;
}

/**
 * The text of `.github/CODEOWNERS` for a path table. Throws in the old form (without `paden`) and like `padenVan`.
 * @param {unknown} gates the parsed gates.json, possibly merged with the app file (`samengevoegd`)
 * @param {string} eigenaar the handle, without `@`
 * @param {readonly string[]} [appGlobs] globs from the app file: an error in them names `.claude/gates.app.json`
 * @returns {string}
 */
export function codeownersTekst(gates, eigenaar, appGlobs = []) {
  const paden = padenVan(gates);
  if (paden === null) throw new Error(OUDE_VORM_ZONDER_PADEN);
  const rijen = Object.entries(paden).map(([glob, rij]) => ({
    patroon: patroon(glob, appGlobs.includes(glob) ? APP_BESTAND : '.claude/gates.json'),
    besluit: rijNiveau(rij).besluit,
  }));
  const breedte = Math.max(1, ...rijen.map((rij) => rij.patroon.length));
  /** @param {string} tekst */
  const metEigenaar = (tekst) => `${tekst.padEnd(breedte)} @${eigenaar}`;
  return [
    ...KOP,
    metEigenaar('*'),
    ...rijen.filter((rij) => rij.besluit === 'agent').map((rij) => rij.patroon),
    ...rijen.filter((rij) => rij.besluit !== 'agent').map((rij) => metEigenaar(rij.patroon)),
    '',
  ].join('\n');
}

/**
 * One segment of a pattern as a regex source: `*` zero or more characters within the segment, `?` one character.
 * @param {string} segment
 */
function segmentBron(segment) {
  return [...segment]
    .map((teken) => {
      if (teken === '*') return '[^/]*';
      return teken === '?' ? '[^/]' : teken.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    })
    .join('');
}

/**
 * The segments of a pattern as a regex source. `**` as a whole segment is zero or more directories: at the front
 * `(?:.*\/)?`, at the end everything below, in between `/(?:.*\/)?`.
 * @param {readonly string[]} delen
 */
function delenBron(delen) {
  return delen
    .map((deel, index) => {
      const laatste = index === delen.length - 1;
      if (deel !== '**') return segmentBron(deel) + (laatste ? '' : '/');
      return laatste ? '.*' : '(?:.*/)?';
    })
    .join('');
}

/**
 * The match rules of CODEOWNERS (gitignore-like): a pattern without `/` (except at the end) applies at any depth, with a
 * `/` at the front or in between only from the root; a `/` at the end is a directory and covers everything below; a
 * pattern that hits a directory also covers everything below, except when it ends with `/*` (only the files directly in
 * that directory).
 * @param {string} ruw the pattern as it stands in CODEOWNERS
 * @returns {RegExp}
 */
function patroonRegex(ruw) {
  const map = ruw.endsWith('/');
  const zonderEind = map ? ruw.slice(0, -1) : ruw;
  const verankerd = zonderEind.includes('/');
  const delen = zonderEind.replace(/^\//, '').split('/');
  const direct = !map && delen.length > 1 && delen.at(-1) === '*';
  const eronder = direct ? '' : `(?:/.*)${map ? '' : '?'}`;
  return new RegExp(`^${verankerd ? '' : '(?:.*/)?'}${delenBron(delen)}${eronder}$`);
}

/**
 * The owner of a path according to a CODEOWNERS text: the last matching pattern wins; a pattern without an owner lifts
 * an earlier pattern. Comments and empty lines do not count.
 * @param {string} tekst the content of CODEOWNERS
 * @param {string} pad relative path from the root, with `/`
 * @returns {string | null} the owners of the winning line (as they stand, with `@`), or null
 */
export function eigenaarVan(tekst, pad) {
  const regels = tekst
    .split('\n')
    .map((regel) => regel.trim())
    .filter((regel) => regel !== '' && !regel.startsWith('#'))
    .map((regel) => regel.split(/\s+/));
  const winnaar = regels.findLast(([eerste = '']) => patroonRegex(eerste).test(pad));
  const rest = winnaar === undefined ? [] : winnaar.slice(1);
  const commentaar = rest.findIndex((deel) => deel.startsWith('#'));
  const eigenaars = commentaar === -1 ? rest : rest.slice(0, commentaar);
  return eigenaars.length === 0 ? null : eigenaars.join(' ');
}

async function main() {
  // Loaded only here: app-init.mjs imports this file, and copies of app-init carry only padtabel.mjs along.
  const { dutchFlags } = await import('../../rails/hooks/lib/bilingual.mjs');
  const root = path.join(import.meta.dirname, '../..');
  /** @type {unknown} */
  const gates = JSON.parse(readFileSync(path.join(root, '.claude/gates.json'), 'utf8'));
  const eigenaar = eersteGoedkeurder(gates);
  if (eigenaar === null) throw new Error('.claude/gates.json: goedkeurders is leeg; zonder handle geen CODEOWNERS');
  const appPad = path.join(root, APP_BESTAND);
  /** @type {unknown} */
  const app = existsSync(appPad) ? JSON.parse(readFileSync(appPad, 'utf8')) : null;
  const tekst = codeownersTekst(samengevoegd(gates, app), eigenaar, app === null ? [] : globsUitApp(app, gates));
  if (!dutchFlags('codeowners.mjs', process.argv.slice(2), ['codeownersFlags']).includes('--schrijf')) {
    process.stdout.write(tekst);
    return;
  }
  writeFileSync(path.join(root, CODEOWNERS), tekst);
  console.log(`✓ ${CODEOWNERS} geschreven voor @${eigenaar}`);
}

if (import.meta.main) await main();
