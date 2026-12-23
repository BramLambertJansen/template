// Who merges (spec agent-samenvoegen AC-1, AC-2, AC-12 and AC-13, ADR 0093 point 4): the path check per path (owner path,
// framework R-REPO-03) and the check on the status line of a spec (decision B1). Shared by `pnpm pr:merge` and
// `feiten.mjs pad`; so only built-in modules, the path table and `./veld.mjs`, so `feiten.mjs pad` also works without a toolchain.
// The loader of the path table is shared by `feiten.mjs pad` and the preflight (AC-17).
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  APP_BESTAND,
  appGlobs,
  globMatch,
  nederlandseGates,
  onderhoudVan,
  padNiveau,
  samengevoegd,
} from '../../rails/hooks/lib/padtabel.mjs';
import { veld } from './veld.mjs';

/** The parsed app file; invalid JSON throws with the name of the file. @param {string} bestand @returns {unknown} */
function leesApp(bestand) {
  try {
    return JSON.parse(readFileSync(bestand, 'utf8'));
  } catch (fout) {
    throw new Error(`${APP_BESTAND}: ${fout instanceof Error ? fout.message : String(fout)}`, { cause: fout });
  }
}

/**
 * The path table of the worktree in `root` (default the current directory): `.claude/gates.json` merged with the app file (spec
 * app-padtabel). `uitApp` are the globs only the app file has. Throws when one of the two
 * cannot be read; an error about the app file starts with its name.
 * @param {string} [root] @returns {{ uitApp: string[], tabel: unknown }}
 */
export function leesPadtabel(root = '.') {
  /** @type {unknown} */
  const gates = JSON.parse(readFileSync(path.join(root, '.claude/gates.json'), 'utf8'));
  const appPad = path.join(root, APP_BESTAND);
  const app = existsSync(appPad) ? leesApp(appPad) : null;
  const uitApp = app === null ? [] : appGlobs(app, gates);
  return { uitApp, tabel: samengevoegd(gates, app) };
}

// The zones of `check-core`: in an app always an owner path (ADR 0093 point 4).
const CORE_ZONES = ['src/core/', 'docs/template/'];
const SPEC_MAPPEN = ['docs/specs/', 'docs/template/specs/'];

/** The globs from `migraties`; missing is empty, another shape throws. @param {unknown} tabel @returns {string[]} */
function migraties(tabel) {
  const lijst = veld(tabel, 'migraties');
  if (lijst === undefined) return [];
  if (!Array.isArray(lijst) || !lijst.every((glob) => typeof glob === 'string'))
    throw new Error('.claude/gates.json: migraties is not a list');
  return lijst;
}

/**
 * Is a path an owner path, so the owner merges (ADR 0093 point 4, spec agent-samenvoegen AC-1 and AC-2)? In the
 * template (`onderhoud.repository` is this repository): every path whose decision is not `agent`. In an app: decision
 * `besluit-pr`, write `voorReview` or higher, a migration, or a zone of `check-core`. `tabel` is the raw gates content,
 * already merged with the app file; throws on a path table that cannot be read (old shape, `paden` not an object).
 * English keys and values count as the Dutch ones (spec english-conversion-expand, part F).
 * @param {string} bestand @param {unknown} ruw @param {string} repo @returns {boolean}
 */
export function beschermdPad(bestand, ruw, repo) {
  const tabel = nederlandseGates(ruw);
  const niveau = padNiveau(bestand, tabel);
  const onderhoud = onderhoudVan(veld(tabel, 'onderhoud'));
  if (onderhoud?.repository.toLowerCase() === repo.toLowerCase()) return niveau.besluit !== 'agent';
  return (
    niveau.besluit === 'besluit-pr' ||
    niveau.schrijven === 'voorReview' ||
    niveau.schrijven === 'altijdVragen' ||
    migraties(tabel).some((glob) => globMatch(glob, bestand)) ||
    CORE_ZONES.some((zone) => bestand.startsWith(zone))
  );
}

/** A spec path: under a spec directory and ends in `.md` (AC-12). @param {unknown} pad */
export function isSpecPad(pad) {
  return typeof pad === 'string' && pad.endsWith('.md') && SPEC_MAPPEN.some((map) => pad.startsWith(map));
}

/** An added or removed line that starts with `status:`; header lines `+++`/`---` do not count. @param {string} patch */
function statusInPatch(patch) {
  return patch.split('\n').some((regel) => /^[+-]status:/.test(regel));
}

/**
 * Does this file from `pulls/<nr>/files` touch the status line of a spec (AC-12, decision B1)? (a) a `status:` line in
 * the patch, (b) no patch while `changes` is not the number 0, (c) a spec that moves across the boundary of the spec
 * directories.
 * @param {unknown} item @returns {boolean}
 */
export function specStatusGeraakt(item) {
  const naam = veld(item, 'filename');
  const vorige = veld(item, 'previous_filename');
  const heeftVorige = typeof vorige === 'string' && vorige !== '';
  if (heeftVorige && isSpecPad(naam) !== isSpecPad(vorige)) return true;
  if (!isSpecPad(naam) && !(heeftVorige && isSpecPad(vorige))) return false;
  const patch = veld(item, 'patch');
  if (typeof patch === 'string') return statusInPatch(patch);
  return veld(item, 'changes') !== 0;
}

/**
 * Who merges a PR that touches this path (AC-13): `eigenaar (modus)` outside mode `niet-kritiek`, `eigenaar` on an owner
 * path, otherwise `hoofdsessie`, for a spec path with ` (statusregel van een spec: eigenaar)`. The repository: the one
 * from `onderhoud` in the template, otherwise none (app). @param {string} pad @param {unknown} ruw @returns {string}
 */
export function mergeDoor(pad, ruw) {
  const tabel = nederlandseGates(ruw);
  if (veld(tabel, 'merge') !== 'niet-kritiek') return 'eigenaar (modus)';
  const repo = onderhoudVan(veld(tabel, 'onderhoud'))?.repository ?? '';
  if (beschermdPad(pad, tabel, repo)) return 'eigenaar';
  return isSpecPad(pad) ? 'hoofdsessie (status line of a spec: eigenaar)' : 'hoofdsessie';
}
