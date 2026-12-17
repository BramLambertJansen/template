// Pure parts of scripts/kit/feiten.mjs: caps for ADRs, specs and phase, next numbers, phase from the roadmap and the
// text rendering.
// No file access, so test/scripts/feiten.test.ts can test them with input as text.
import { isSectionHeading, NO_PHASE, PHASE_REFS } from './roadmap-words.mjs';

const ROADMAP = 'docs/roadmap.md';

/** @typedef {{ nummer: string, titel: string, status: string }} Adr */
/** @typedef {{ spec: string, status: string }} Spec */

/** @param {string} status */
function isHistorisch(status) {
  return status === 'vervallen' || status.startsWith('vervangen door');
}

/**
 * The next free number of one ADR directory, over the full list (superseded and withdrawn ADRs and duplicate numbers too).
 * Numbers count per directory (ADR 0089 point 6).
 * @param {readonly { nummer: string }[]} list
 */
export function nextAdr(list) {
  return String(Math.max(0, ...list.map((adr) => Number(adr.nummer))) + 1).padStart(4, '0');
}

const ADR_GETOOND = 10;
const SPEC_OPEN = ['voorstel', 'goedgekeurd'];
const VOLGENDE_GETOOND = 5;

/**
 * By default the proposed (and unknown) ADRs and the ten accepted ones with the highest number, plus one count line; `alle`
 * shows the full list (meting-stuurt/AC-5). So the output does not grow with every new ADR (R-DOC-09).
 * The list is of one directory; `volgende` is the free number of that directory.
 * @param {readonly Adr[]} list
 * @param {boolean} alle
 * @param {readonly string[]} [gereserveerd]
 */
export function adrOverzicht(list, alle, gereserveerd = []) {
  const volgende = nextAdr([...list, ...gereserveerd.map((nummer) => ({ nummer }))]);
  if (alle) return { lijst: list, volgende };
  const geaccepteerd = list.filter((adr) => adr.status === 'geaccepteerd');
  const nieuwste = new Set([...geaccepteerd].sort((a, b) => Number(b.nummer) - Number(a.nummer)).slice(0, ADR_GETOOND));
  const historisch = list.filter((adr) => isHistorisch(adr.status)).length;
  const ouder = geaccepteerd.length - nieuwste.size;
  return {
    lijst: list.filter((adr) => nieuwste.has(adr) || (adr.status !== 'geaccepteerd' && !isHistorisch(adr.status))),
    overig: `${String(ouder)} older geaccepteerd, ${String(historisch)} superseded/withdrawn (feiten adr --alle, also for a valid ADR outside the ten)`,
    volgende,
  };
}

/** A spec that still needs building: `voorstel`, `goedgekeurd` or `deels <n>/<m>` (ADR 0104). @param {string} status */
const isOpen = (status) => SPEC_OPEN.includes(status) || status.startsWith('deels ');

/**
 * By default only specs on `voorstel`, `goedgekeurd` and partly built, plus one line with the count per other status (the
 * state `gebouwd` and `vervallen`); `alle` shows the full list (meting-stuurt/AC-5, gebouwd-zonder-nummer/AC-25).
 * @param {readonly Spec[]} list
 * @param {boolean} alle
 * @param {string} [map] the directory of this list, for the count line
 */
export function specsOverzicht(list, alle, map = 'docs/specs/') {
  if (alle) return list;
  /** @type {Map<string, number>} */
  const anders = new Map();
  for (const { status } of list) if (!isOpen(status)) anders.set(status, (anders.get(status) ?? 0) + 1);
  const telling = [...anders].map(([status, aantal]) => `${String(aantal)} ${status}`).join(', ');
  return {
    lijst: list.filter(({ status }) => isOpen(status)),
    overig: `${telling === '' ? 'no others' : telling} (feiten specs --alle or ${map})`,
  };
}

/** The line under `specs` when a shown spec names a roadmap id (roadmap/AC-18, lesson #1076). */
export const SPECS_ROADMAP =
  'if your PR fully builds a spec with a roadmap id (ST-nn, roadmap stuk n), docs/roadmap.md must change too (owner path: include it in the approval request)';

/**
 * One row in the text form: name and status column, plus the roadmap id for a spec that still needs building (roadmap/AC-18).
 * @param {unknown} rij @returns {unknown}
 */
function specsRij(rij) {
  if (typeof rij !== 'object' || rij === null || !('spec' in rij) || !('status' in rij)) return rij;
  const { spec, status } = rij;
  const roadmap = 'roadmap' in rij && typeof status === 'string' && isOpen(status) ? rij.roadmap : undefined;
  return roadmap === undefined ? { spec, status } : { spec, status, roadmap };
}

/**
 * The text form of the section `specs`: per spec only name and status column; `stand`, `gebouwd` and `levend` are only in
 * `--json` (gebouwd-zonder-nummer/AC-25), so the text does not grow with the AC coverage. A spec that still needs building
 * and names a roadmap id shows that id; then one line `roadmap:` follows (roadmap/AC-18), so docs/roadmap.md comes into
 * the approval request up front and not only at check:roadmap in the pre-push.
 * @param {unknown} sectie the output of `lezerSecties(…).specs()`
 * @returns {unknown}
 */
export function specsTekst(sectie) {
  if (typeof sectie !== 'object' || sectie === null) return sectie;
  const uit = Object.fromEntries(
    Object.entries(sectie).map(([sleutel, waarde]) => [sleutel, Array.isArray(waarde) ? waarde.map(specsRij) : waarde]),
  );
  const metId = Object.values(uit).some(
    (waarde) =>
      Array.isArray(waarde) && waarde.some((rij) => typeof rij === 'object' && rij !== null && 'roadmap' in rij),
  );
  return metId ? { ...uit, roadmap: SPECS_ROADMAP } : uit;
}

/**
 * One section with a heading per directory (templateregime/AC-11): the list under the directory name, the count line under
 * `overig <map>`. So every list stays a list of its own in the text rendering.
 * @param {readonly { map: string, overzicht: unknown }[]} delen
 * @returns {Record<string, unknown>}
 */
export function perMap(delen) {
  /** @type {Record<string, unknown>} */
  const uit = {};
  for (const { map, overzicht } of delen) {
    if (Array.isArray(overzicht)) uit[map] = overzicht;
    else if (typeof overzicht === 'object' && overzicht !== null)
      for (const [sleutel, waarde] of Object.entries(overzicht))
        uit[sleutel === 'lijst' ? map : `${sleutel} ${map}`] = waarde;
  }
  return uit;
}

/**
 * Components as text: variants as `prop=a|b`, `publiek`/`intern` as a label, the import name only when it differs.
 * @param {readonly { naam: string, bron: string, publiek: boolean, varianten: Record<string, readonly string[]>, importnamen: readonly string[] }[]} list
 */
export function componentenTekst(list) {
  return list.map(({ naam, bron, publiek, varianten, importnamen }) => {
    const props = Object.entries(varianten).map(([prop, values]) => `${prop}=${values.join('|')}`);
    const eigenNaam = importnamen.length === 0 || (importnamen.length === 1 && importnamen[0] === naam);
    return [
      naam,
      publiek ? 'publiek' : 'intern',
      bron,
      ...props,
      ...(eigenNaam ? [] : [`import ${importnamen.join(', ')}`]),
    ].join(' · ');
  });
}

/**
 * Lines of a `## kop` section, with the line number (1-based) in the file.
 * @param {readonly string[]} lines
 * @param {string} heading
 */
function sectionLines(lines, heading) {
  const start = lines.findIndex((line) => isSectionHeading(line.trim(), heading));
  if (start === -1) return [];
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('## '));
  return (end === -1 ? rest : rest.slice(0, end)).map((text, index) => ({ text, regel: start + 2 + index }));
}

/**
 * The phase of a roadmap item from its first line (also for check:roadmap, meting-stuurt/AC-7). "uit fase N" names an
 * origin, not a phase; an item without a phase (NO_PHASE) wins over a number; a bare `stuk X` is phase 1.
 * @param {string} first
 * @returns {{ nummer: number, label: string } | null}
 */
export function faseVan(first) {
  if (NO_PHASE.test(first)) return null;
  const tekst = PHASE_REFS.reduce((rest, { from }) => rest.replace(from, ' '), first);
  // The first reference in the text wins, in either language (spec english-conversion-expand/AC-14); the label is Dutch.
  const fase = PHASE_REFS.map(({ phase }) => phase.exec(tekst))
    .filter((match) => match !== null)
    .sort((a, b) => a.index - b.index)[0];
  if (fase !== undefined) {
    const nummer = Number(fase[1]);
    return {
      nummer,
      label: fase[2] === undefined ? `fase ${String(nummer)}` : `fase ${String(nummer)} (stuk ${fase[2]})`,
    };
  }
  // The parts are under "### Fase 1 — Fundament" in the roadmap.
  const stuk = PHASE_REFS[0]?.part?.exec(tekst) ?? null;
  return stuk === null ? null : { nummer: 1, label: `fase 1 (stuk ${stuk[1] ?? ''})` };
}

/**
 * @param {string} block
 * @param {readonly Spec[]} specs
 */
function specsIn(block, specs) {
  return specs
    .map(({ spec, status }) => ({ naam: spec.replace(/\.md$/, ''), status }))
    .filter(({ naam }) => {
      const escaped = naam.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`(?:specs/|spec |\`)${escaped}(?:\\.md)?(?![\\w-])`).test(block);
    })
    .map(({ naam, status }) => `spec ${naam} (${status})`);
}

/**
 * Open items (`- [ ]`) of one roadmap section with title, phase, named specs and line number.
 * @param {readonly { text: string, regel: number }[]} lines
 * @param {{ sectie: string, specs: readonly Spec[] }} context
 */
function openItems(lines, { sectie, specs }) {
  return lines.flatMap(({ text, regel }, index) => {
    if (!text.startsWith('- [ ] ')) return [];
    const next = lines.slice(index + 1).findIndex((line) => !line.text.startsWith(' ') && line.text.trim() !== '');
    const block = lines
      .slice(index, next === -1 ? undefined : index + 1 + next)
      .map((line) => line.text)
      .join('\n');
    const titel = /\*\*(.+?)\*\*/.exec(text)?.[1] ?? text.slice(6, 86);
    const fase = faseVan(text)?.label;
    const waar = `${ROADMAP}:${regel}`;
    return [
      [sectie, titel, fase ?? `phase unknown → read ${waar}`, ...specsIn(block, specs), ...(fase ? [waar] : [])].join(
        ' · ',
      ),
    ];
  });
}

/**
 * What the reviewer needs to choose the phase (docs/dod.md:3) without reading the whole roadmap: everything under "Nu", the
 * first five under "Volgende" and a count line; `alle` shows everything (meting-stuurt/AC-5).
 * @param {{ roadmap: string | null, dod: string | null, specs: readonly Spec[], alle?: boolean }} input
 */
export function faseOverzicht({ roadmap, dod, specs, alle = false }) {
  const lines = roadmap?.split('\n') ?? [];
  const nu = sectionLines(lines, 'Nu');
  const volgende = sectionLines(lines, 'Volgende');
  if (nu.length === 0 && volgende.length === 0) return { fase: `unknown → read ${ROADMAP}` };
  const kopjes = (dod ?? '')
    .split('\n')
    .filter((line) => line.startsWith('## '))
    .map((line) => line.slice(3));
  const later = openItems(volgende, { sectie: 'Volgende', specs });
  const getoond = alle ? later : later.slice(0, VOLGENDE_GETOOND);
  return {
    regel:
      'phase of the roadmap items the PR ticks or touches; several phases: go through them all; doubt: the owner (docs/dod.md:3)',
    dod: kopjes.length > 0 ? kopjes.join(' · ') : 'unknown → read docs/dod.md',
    open: [...openItems(nu, { sectie: 'Nu', specs }), ...getoond],
    ...(alle
      ? {}
      : { overig: `${String(later.length - getoond.length)} more open under Volgende (feiten fase --alle)` }),
    anders: `if the item is not in this list (ticked, Geparkeerd, Gebouwd) or the phase is unknown → read ${ROADMAP}`,
  };
}

/** @param {unknown} value */
function field(value) {
  // An empty list stays visible: a permission without roles is information (the tester derives the forbidden roles).
  if (Array.isArray(value)) return value.length === 0 ? '(none)' : value.map(String).join(', ');
  if (typeof value !== 'object' || value === null) return String(value);
  return Object.entries(value)
    .map(([key, content]) => `${key}=${Array.isArray(content) ? content.join('|') : String(content)}`)
    .join(' ');
}

/** @param {unknown} value */
function inline(value) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return field(value);
  return Object.values(value)
    .map(field)
    .filter((text) => text !== '')
    .join(' · ');
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function render(value) {
  if (Array.isArray(value)) return value.length === 0 ? '(none)' : value.map((item) => `- ${inline(item)}`).join('\n');
  if (typeof value !== 'object' || value === null) return String(value);
  return Object.entries(value)
    .map(([key, content]) => (Array.isArray(content) ? `${key}:\n${render(content)}` : `${key}: ${inline(content)}`))
    .join('\n');
}

/**
 * @param {readonly { naam: string, kop?: string, inhoud: unknown }[]} sections
 */
export function toText(sections) {
  return sections
    .map(({ naam, kop, inhoud }) => `## ${naam}${kop === undefined ? '' : ` (${kop})`}\n${render(inhoud)}`)
    .join('\n\n');
}

// Integrations (spec koppeling-agentlaag): the registry of the app and per trait which values have a building block. The
// catalogue comes from core (integrationTraitCatalog), so no second list here.

const REGISTER = 'src/api/integrations/index.ts';
const KENMERKEN = /** @type {const} */ (['auth', 'direction', 'cadence', 'sensitivity', 'cost', 'source']);

/** @param {readonly string[]} values */
const opsomming = (values) => (values.length === 0 ? '(none)' : values.join(', '));

/**
 * @param {readonly import('../../src/core/api/integrations/index.ts').IntegrationDef[]} defs
 * @param {readonly import('../../src/core/api/integrations/index.ts').IntegrationTraitInfo[]} catalogus
 * @returns {{ json: { register: string, geregistreerd: { naam: string, hosts: string[], kenmerken: import('../../src/core/api/integrations/index.ts').IntegrationTraits }[], kenmerken: { kenmerk: string, lijst: boolean, gebouwd: string[], ontbreekt: string[] }[] }, kop: string, inhoud: { geregistreerd: string[], kenmerken: string[] } }}
 */
export function koppelingenOverzicht(defs, catalogus) {
  const kenmerken = catalogus.map((info) => ({
    kenmerk: info.trait,
    lijst: info.list,
    gebouwd: info.values.filter(({ built }) => built).map(({ value }) => value),
    ontbreekt: info.values.filter(({ built }) => !built).map(({ value }) => value),
  }));
  const geregistreerd = defs.map((def) => ({ naam: def.name, hosts: [...def.hosts], kenmerken: def.traits }));
  const waarde = (/** @type {string | readonly string[]} */ v) => (typeof v === 'string' ? v : v.join('|'));
  return {
    json: { register: REGISTER, geregistreerd, kenmerken },
    kop: `register ${REGISTER}; ontbreekt = no building block: stop, skill nieuwe-koppeling`,
    inhoud: {
      geregistreerd: geregistreerd.map(
        ({ naam, hosts, kenmerken: k }) =>
          `${naam} · hosts: ${hosts.join(', ')} · ${KENMERKEN.map((key) => `${key}=${waarde(k[key])}`).join(' ')}`,
      ),
      kenmerken: kenmerken.map(
        ({ kenmerk, lijst, gebouwd, ontbreekt }) =>
          `${kenmerk}${lijst ? ' (list)' : ''} · gebouwd: ${opsomming(gebouwd)} · ontbreekt: ${opsomming(ontbreekt)}`,
      ),
    },
  };
}
