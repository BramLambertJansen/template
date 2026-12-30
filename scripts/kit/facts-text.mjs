// Pure parts of scripts/kit/facts.mjs: caps for ADRs and specs, next numbers, the phases of the DoD and the text
// rendering.
// No file access, so test/scripts/facts.test.ts can test them with input as text.

/** The order of the sections without a section name (everything), as facts.mjs always showed them. */
export const ORDER = [
  'gates',
  'adr',
  'specs',
  'migrations',
  'routes',
  'permissions',
  'error-codes',
  'integrations',
  'components',
  'tokens',
  'phase',
  'recipes',
];

/** @typedef {{ number: string, title: string, status: string }} Adr */
/** @typedef {{ spec: string, status: string }} Spec */

/** @param {string} status */
function isHistorical(status) {
  return status === 'withdrawn' || status.startsWith('superseded by');
}

/**
 * The next free number of one ADR directory, over the full list (superseded and withdrawn ADRs and duplicate numbers too).
 * Numbers count per directory (ADR 0089 point 6).
 * @param {readonly { number: string }[]} list
 */
export function nextAdr(list) {
  return String(Math.max(0, ...list.map((adr) => Number(adr.number))) + 1).padStart(4, '0');
}

const ADR_SHOWN = 10;
const SPEC_OPEN = ['proposed', 'approved'];

/**
 * By default the proposed (and unknown) ADRs and the ten accepted ones with the highest number, plus one count line; `all`
 * shows the full list (meting-stuurt/AC-5). So the output does not grow with every new ADR (R-DOC-09).
 * The list is of one directory; `next` is the free number of that directory.
 * @param {readonly Adr[]} list
 * @param {boolean} all
 * @param {readonly string[]} [reserved]
 */
export function adrOverview(list, all, reserved = []) {
  const next = nextAdr([...list, ...reserved.map((number) => ({ number }))]);
  if (all) return { list, next };
  const accepted = list.filter((adr) => adr.status === 'accepted');
  const newest = new Set([...accepted].sort((a, b) => Number(b.number) - Number(a.number)).slice(0, ADR_SHOWN));
  const historical = list.filter((adr) => isHistorical(adr.status)).length;
  const parent = accepted.length - newest.size;
  return {
    list: list.filter((adr) => newest.has(adr) || (adr.status !== 'accepted' && !isHistorical(adr.status))),
    rest: `${String(parent)} older accepted, ${String(historical)} superseded/withdrawn (facts adr --all, also for a valid ADR outside the ten)`,
    next,
  };
}

/** A spec that still needs building: `proposed`, `approved` or `partly <n>/<m>` (ADR 0104). @param {string} status */
const isOpen = (status) => SPEC_OPEN.includes(status) || status.startsWith('partly ');

/**
 * By default only specs on `proposed`, `approved` and partly built, plus one line with the count per other status (the
 * state `built` and `withdrawn`); `all` shows the full list (meting-stuurt/AC-5, gebouwd-zonder-nummer/AC-25).
 * @param {readonly Spec[]} list
 * @param {boolean} all
 * @param {string} [map] the directory of this list, for the count line
 */
export function specsOverview(list, all, map = 'docs/specs/') {
  if (all) return list;
  /** @type {Map<string, number>} */
  const otherwise = new Map();
  for (const { status } of list) if (!isOpen(status)) otherwise.set(status, (otherwise.get(status) ?? 0) + 1);
  const counted = [...otherwise].map(([status, count]) => `${String(count)} ${status}`).join(', ');
  return {
    list: list.filter(({ status }) => isOpen(status)),
    rest: `${counted === '' ? 'no others' : counted} (facts specs --all or ${map})`,
  };
}

/**
 * One row in the text form: name and status column.
 * @param {unknown} row @returns {unknown}
 */
function specsRow(row) {
  if (typeof row !== 'object' || row === null || !('spec' in row) || !('status' in row)) return row;
  const { spec, status } = row;
  return { spec, status };
}

/**
 * The text form of the section `specs`: per spec only name and status column; `stand`, `built` and `living` are only in
 * `--json` (gebouwd-zonder-nummer/AC-25), so the text does not grow with the AC coverage.
 * @param {unknown} section the output of `readerSections(…).specs()`
 * @returns {unknown}
 */
export function specsText(section) {
  if (typeof section !== 'object' || section === null) return section;
  return Object.fromEntries(
    Object.entries(section).map(([key, value]) => [key, Array.isArray(value) ? value.map(specsRow) : value]),
  );
}

/**
 * One section with a heading per directory (templateregime/AC-11): the list under the directory name, the count line under
 * `rest <folder>`. So every list stays a list of its own in the text rendering.
 * @param {readonly { map: string, overview: unknown }[]} parts
 * @returns {Record<string, unknown>}
 */
export function perMap(parts) {
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const { map, overview } of parts) {
    if (Array.isArray(overview)) out[map] = overview;
    else if (typeof overview === 'object' && overview !== null)
      for (const [key, value] of Object.entries(overview)) out[key === 'list' ? map : `${key} ${map}`] = value;
  }
  return out;
}

/**
 * Components as text: variants as `prop=a|b`, `public`/`internal` as a label, the import name only when it differs.
 * @param {readonly { name: string, source: string, isPublic: boolean, variants: Record<string, readonly string[]>, importNames: readonly string[] }[]} list
 */
export function componentsText(list) {
  return list.map(({ name, source, isPublic, variants, importNames }) => {
    const props = Object.entries(variants).map(([prop, values]) => `${prop}=${values.join('|')}`);
    const ownName = importNames.length === 0 || (importNames.length === 1 && importNames[0] === name);
    return [
      name,
      isPublic ? 'public' : 'internal',
      source,
      ...props,
      ...(ownName ? [] : [`import ${importNames.join(', ')}`]),
    ].join(' · ');
  });
}

/**
 * The section `phase`: how the reviewer chooses the phase, and the headings of the DoD (roadmap-removed/AC-1 and AC-2).
 * @param {string | null} dod the text of docs/dod.md
 */
export function phaseOverview(dod) {
  const headings = (dod ?? '')
    .split('\n')
    .filter((line) => line.startsWith('## '))
    .map((line) => line.slice(3));
  return {
    line: 'choose the phase from the work itself; several phases: go through them all; doubt: the owner (docs/dod.md:3)',
    dod: headings.length > 0 ? headings.join(' · ') : 'unknown → read docs/dod.md',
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
 * @param {readonly { name: string, heading?: string, content: unknown }[]} sections
 */
export function toText(sections) {
  return sections
    .map(
      ({ name, heading, content }) => `## ${name}${heading === undefined ? '' : ` (${heading})`}\n${render(content)}`,
    )
    .join('\n\n');
}

// Integrations (spec koppeling-agentlaag): the registry of the app and per trait which values have a building block. The
// catalogue comes from core (integrationTraitCatalog), so no second list here.

const REGISTER = 'src/api/integrations/index.ts';
const TRAITS = /** @type {const} */ (['auth', 'direction', 'cadence', 'sensitivity', 'cost', 'source']);

/** @param {readonly string[]} values */
const enumeration = (values) => (values.length === 0 ? '(none)' : values.join(', '));

/**
 * @param {readonly import('../../src/core/api/integrations/index.ts').IntegrationDef[]} defs
 * @param {readonly import('../../src/core/api/integrations/index.ts').IntegrationTraitInfo[]} catalogue
 * @returns {{ json: { register: string, registered: { name: string, hosts: string[], traits: import('../../src/core/api/integrations/index.ts').IntegrationTraits }[], traits: { trait: string, list: boolean, built: string[], missing: string[] }[] }, heading: string, content: { registered: string[], traits: string[] } }}
 */
export function integrationsOverview(defs, catalogue) {
  const traits = catalogue.map((info) => ({
    trait: info.trait,
    list: info.list,
    built: info.values.filter(({ built }) => built).map(({ value }) => value),
    missing: info.values.filter(({ built }) => !built).map(({ value }) => value),
  }));
  const registered = defs.map((def) => ({ name: def.name, hosts: [...def.hosts], traits: def.traits }));
  const value = (/** @type {string | readonly string[]} */ v) => (typeof v === 'string' ? v : v.join('|'));
  return {
    json: { register: REGISTER, registered, traits },
    heading: `register ${REGISTER}; missing = no building block: stop, skill new-integration`,
    content: {
      registered: registered.map(
        ({ name, hosts, traits: k }) =>
          `${name} · hosts: ${hosts.join(', ')} · ${TRAITS.map((key) => `${key}=${value(k[key])}`).join(' ')}`,
      ),
      traits: traits.map(
        ({ trait, list, built, missing }) =>
          `${trait}${list ? ' (list)' : ''} · built: ${enumeration(built)} · missing: ${enumeration(missing)}`,
      ),
    },
  };
}
