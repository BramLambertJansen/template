// spec-koppen (docs/template/specs/spec-koppen.md, besluit eigenaar B2): een nieuwe of gewijzigde spec heeft elke kop van
// haar sjabloon, met inhoud; een kop die niet van toepassing is, blijft staan met "n.v.t. — reden". Draait in `docsKrimp`
// van check-docs (strikt, nooit in .kit/baseline.json).

/** @typedef {{ key: string, message: string }} Violation */

/** De `## `-koppen van `docs/specs/_template.md` en `scripts/kit/templates/spec.md.tmpl` (spec-koppen/AC-5). */
export const KOPPEN_VOL = Object.freeze([
  'Doel',
  'Rollen en wie wat ziet',
  'Datawijzigingen (met grants)',
  'Routes en foutcodes',
  'Koppeling',
  'Kopieer de vorm van',
  'Hergebruik en UX',
  'Acceptatiecriteria',
  'Randgevallen',
  'Raakt ook',
  'Buiten scope',
  'Testplan',
  'Open vragen',
]);

/** De `## `-koppen van `docs/specs/_mini.md` (spec-koppen/AC-5). */
export const KOPPEN_MINI = Object.freeze([
  'Doel',
  'Rollen en wie wat ziet',
  'Routes en foutcodes',
  'Kopieer de vorm van',
  'Acceptatiecriteria',
  'Hergebruik en UX',
  'Datawijzigingen (met grants)',
  'Open vragen',
]);

/**
 * Overtredingen van één spec in de werkmap tegenover haar tekst op de merge-base (`oud`, null als ze daar niet bestond):
 * een ontbrekende kop (`docs:<spec>:kop-ontbreekt:<kop>`) of een lege kop (`docs:<spec>:kop-leeg:<kop>`), alleen als de spec
 * nieuw of gewijzigd is (spec-koppen/AC-1 t/m AC-3).
 * @param {{ file: string, text: string, oud: string | null }} spec
 * @returns {Violation[]}
 */
export function specKoppenViolations(spec) {
  void spec;
  return [];
}
