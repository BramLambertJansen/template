// Wie merget (spec agent-samenvoegen AC-1, AC-2, AC-12 en AC-13, ADR 0093 punt 4): de padtoets per pad (eigenaarpad, framework
// R-REPO-03) en de toets op de statusregel van een spec (besluit B1). Gedeeld door `pnpm pr:merge` en `feiten.mjs pad`; daarom
// alleen ingebouwde modules en de padtabel, zodat `feiten.mjs pad` ook zonder toolchain werkt.
import { globMatch, nederlandseGates, onderhoudVan, padNiveau } from '../../rails/hooks/lib/padtabel.mjs';

/** @param {unknown} waarde @param {string} sleutel @returns {unknown} */
function veld(waarde, sleutel) {
  return typeof waarde === 'object' && waarde !== null
    ? Object.entries(waarde).find(([k]) => k === sleutel)?.[1]
    : undefined;
}

// De zones van `check-core`: in een app altijd een eigenaarpad (ADR 0093 punt 4).
const CORE_ZONES = ['src/core/', 'docs/template/'];
const SPEC_MAPPEN = ['docs/specs/', 'docs/template/specs/'];

/** De globs uit `migraties`; ontbrekend is leeg, een andere vorm gooit. @param {unknown} tabel @returns {string[]} */
function migraties(tabel) {
  const lijst = veld(tabel, 'migraties');
  if (lijst === undefined) return [];
  if (!Array.isArray(lijst) || !lijst.every((glob) => typeof glob === 'string'))
    throw new Error('.claude/gates.json: migraties is geen lijst');
  return lijst;
}

/**
 * Is een pad een eigenaarpad, zodat de eigenaar samenvoegt (ADR 0093 punt 4, spec agent-samenvoegen AC-1 en AC-2)? In de
 * template (`onderhoud.repository` is deze repository): elk pad waarvan het besluit niet `agent` is. In een app: besluit
 * `besluit-pr`, schrijven `voorReview` of hoger, een migratie, of een zone van `check-core`. `tabel` is de ruwe gates-inhoud, al
 * samengevoegd met het app-bestand; gooit bij een padtabel die niet te lezen is (oude vorm, `paden` geen object). Engelse
 * sleutels en waarden tellen als de Nederlandse (spec english-conversion-expand, deel F).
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

/** Een specpad: onder een specmap en eindigt op `.md` (AC-12). @param {unknown} pad */
export function isSpecPad(pad) {
  return typeof pad === 'string' && pad.endsWith('.md') && SPEC_MAPPEN.some((map) => pad.startsWith(map));
}

/** Een toegevoegde of verwijderde regel die met `status:` begint; kopregels `+++`/`---` niet. @param {string} patch */
function statusInPatch(patch) {
  return patch.split('\n').some((regel) => /^[+-]status:/.test(regel));
}

/**
 * Raakt dit bestand uit `pulls/<nr>/files` de statusregel van een spec (AC-12, besluit B1)? (a) een `status:`-regel in de
 * patch, (b) geen patch terwijl `changes` niet het getal 0 is, (c) een spec die over de grens van de specmappen verhuist.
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
 * Wie merget een PR die dit pad raakt (AC-13): `eigenaar (modus)` buiten modus `niet-kritiek`, `eigenaar` op een eigenaarpad,
 * anders `hoofdsessie`, bij een specpad met ` (statusregel van een spec: eigenaar)`. De repository: die uit `onderhoud` in de
 * template, anders geen (app). @param {string} pad @param {unknown} ruw @returns {string}
 */
export function mergeDoor(pad, ruw) {
  const tabel = nederlandseGates(ruw);
  if (veld(tabel, 'merge') !== 'niet-kritiek') return 'eigenaar (modus)';
  const repo = onderhoudVan(veld(tabel, 'onderhoud'))?.repository ?? '';
  if (beschermdPad(pad, tabel, repo)) return 'eigenaar';
  return isSpecPad(pad) ? 'hoofdsessie (statusregel van een spec: eigenaar)' : 'hoofdsessie';
}
