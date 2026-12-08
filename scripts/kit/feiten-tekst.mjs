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
    overig: `${String(ouder)} oudere geaccepteerd, ${String(historisch)} vervangen/vervallen (feiten adr --alle, ook voor een geldig ADR buiten de tien)`,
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
    overig: `${telling === '' ? 'geen andere' : telling} (feiten specs --alle of ${map})`,
  };
}

/** The line under `specs` when a shown spec names a roadmap id (roadmap/AC-18, lesson #1076). */
export const SPECS_ROADMAP =
  'wordt een spec met een roadmap-id (ST-nn, roadmap stuk n) in je PR volledig gebouwd, dan moet docs/roadmap.md mee (beschermd: neem het op in het akkoordverzoek)';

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
      [sectie, titel, fase ?? `fase onbekend → lees ${waar}`, ...specsIn(block, specs), ...(fase ? [waar] : [])].join(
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
  if (nu.length === 0 && volgende.length === 0) return { fase: `onbekend → lees ${ROADMAP}` };
  const kopjes = (dod ?? '')
    .split('\n')
    .filter((line) => line.startsWith('## '))
    .map((line) => line.slice(3));
  const later = openItems(volgende, { sectie: 'Volgende', specs });
  const getoond = alle ? later : later.slice(0, VOLGENDE_GETOOND);
  return {
    regel:
      'fase van de roadmap-items die de PR aanvinkt of raakt; meer fases: loop ze alle af; twijfel: de eigenaar (docs/dod.md:3)',
    dod: kopjes.length > 0 ? kopjes.join(' · ') : 'onbekend → lees docs/dod.md',
    open: [...openItems(nu, { sectie: 'Nu', specs }), ...getoond],
    ...(alle
      ? {}
      : { overig: `${String(later.length - getoond.length)} meer open onder Volgende (feiten fase --alle)` }),
    anders: `staat het item niet in deze lijst (afgevinkt, Geparkeerd, Gebouwd) of is de fase onbekend → lees ${ROADMAP}`,
  };
}

/** @param {unknown} value */
function field(value) {
  // An empty list stays visible: a permission without roles is information (the tester derives the forbidden roles).
  if (Array.isArray(value)) return value.length === 0 ? '(geen)' : value.map(String).join(', ');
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
  if (Array.isArray(value)) return value.length === 0 ? '(geen)' : value.map((item) => `- ${inline(item)}`).join('\n');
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

// Tokens (spec semantische-tokens, 3c): only CSS as text, no Tailwind or TypeScript. Groups and classes follow from the
// assignments in `@theme inline` (index.css), the default from semantic.css or components.css, the app value from
// theme.css.

/** @typedef {{ selector: string, naam: string, waarde: string, regel: number }} Declaratie */
/** @typedef {{ token: string, klassen: string[], licht: string, donker?: string, app?: string, bron: string, laag?: string, component?: string, standaard?: string }} TokenItem */

const TOKEN_GROEPEN = ['kleur', 'typografie', 'dichtheid', 'lagen', 'beweging'];
const DARK = "[data-theme='dark']";

// Component tokens (spec app-thema, part A): the fixed list of component names; `focus-ring`, `layer` and `qr` are base groups.
const COMPONENTEN = ['button', 'control', 'card', 'dialog', 'table', 'badge', 'tabs', 'notice', 'toast', 'shell'];
const BASISGROEPEN = ['focus-ring', 'layer', 'qr'];
// A component token of the first set gets its own classes; `--control-h` keeps pointing to `--density-control`.
const EIGEN_KLASSE = new RegExp(`^--(${COMPONENTEN.join('|')})-`);

/** @param {string} token */
function componentVan(token) {
  return (
    [...COMPONENTEN, ...BASISGROEPEN]
      .filter((naam) => token.startsWith(`--${naam}-`))
      .sort((a, b) => b.length - a.length)[0] ?? '(onbekend)'
  );
}

/** @param {string} selector */
const isRootBlok = (selector) => selector === ':root' || selector === '[data-app-theme]';

// Order counts: the longest namespace first (`--font-weight-` before `--font-`).
/** @type {readonly { prefix: RegExp, groep: string, klassen: (naam: string) => string[] }[]} */
const NAMESPACES = [
  { prefix: /^--color-(.+)$/, groep: 'kleur', klassen: (n) => [`bg-${n}`, `text-${n}`, `border-${n}`] },
  { prefix: /^--font-weight-(.+)$/, groep: 'typografie', klassen: (n) => [`font-${n}`] },
  { prefix: /^--font-(sans|mono)$/, groep: 'typografie', klassen: (n) => [`font-${n}`] },
  { prefix: /^--text-(\w+?)(?:--line-height)?$/, groep: 'typografie', klassen: (n) => [`text-${n}`] },
  { prefix: /^--spacing$/, groep: 'dichtheid', klassen: () => ['p-*', 'm-*', 'gap-*'] },
  { prefix: /^--spacing-(.+)$/, groep: 'dichtheid', klassen: (n) => [`min-h-${n}`, `h-${n}`] },
  { prefix: /^--z-index-(.+)$/, groep: 'lagen', klassen: (n) => [`z-${n}`] },
  { prefix: /^--transition-duration-(.+)$/, groep: 'beweging', klassen: (n) => [`duration-${n}`] },
  { prefix: /^--ease-(.+)$/, groep: 'beweging', klassen: (n) => [`ease-${n}`] },
];

/**
 * Declarations of custom properties with the innermost block as selector; a value over several lines is joined.
 * @param {string} text
 * @returns {Declaratie[]}
 */
export function cssDeclaraties(text) {
  /** @type {string[]} */
  const stack = [];
  /** @type {Declaratie[]} */
  const out = [];
  /** @type {Declaratie | null} */
  let open = null;
  text
    .replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '))
    .split('\n')
    .forEach((line, index) => {
      if (open !== null) {
        open.waarde = `${open.waarde} ${line.trim()}`.trim();
      } else {
        const block = /^\s*([^{}]+?)\s*\{\s*$/.exec(line);
        if (block !== null) stack.push(block[1] ?? '');
        if (/^\s*\}\s*$/.test(line)) stack.pop();
        const decl = /^\s*(--[\w-]+)\s*:\s*(.*)$/.exec(line);
        if (decl === null) return;
        open = { selector: stack.at(-1) ?? '', naam: decl[1] ?? '', waarde: (decl[2] ?? '').trim(), regel: index + 1 };
        out.push(open);
      }
      if (open?.waarde.endsWith(';')) {
        open.waarde = open.waarde.slice(0, -1).trim();
        open = null;
      }
    });
  return out;
}

/**
 * Group and classes per token from `@theme inline`; a reference via a component token
 * (`--spacing-control: var(--control-h)` → `--density-control`) follows one step.
 * @param {readonly Declaratie[]} theme
 * @param {readonly Declaratie[]} components
 */
function themaKoppelingen(theme, components) {
  /** @type {Map<string, { groep: string, klassen: string[] }>} */
  const koppeling = new Map();
  for (const { naam, waarde } of theme) {
    const ns = NAMESPACES.map((space) => ({ space, match: space.prefix.exec(naam) })).find(({ match }) => match);
    const doel = /^var\((--[\w-]+)\)$/.exec(waarde)?.[1];
    if (ns === undefined || ns.match === null || doel === undefined) continue;
    const via = components.find((decl) => decl.naam === doel);
    const volg = via !== undefined && (doel === '--control-h' || !EIGEN_KLASSE.test(doel));
    const token = volg ? (/var\((--[\w-]+)\)/.exec(via.waarde)?.[1] ?? doel) : doel;
    const klassen = [...(koppeling.get(token)?.klassen ?? []), ...ns.space.klassen(ns.match[1] ?? '')];
    koppeling.set(token, { groep: ns.space.groep, klassen: [...new Set(klassen)] });
  }
  return koppeling;
}

/**
 * @param {readonly Declaratie[]} decls
 * @param {string} token
 * @param {string} selector
 */
function waardeVan(decls, token, selector) {
  return decls.find((decl) => decl.naam === token && decl.selector === selector);
}

/**
 * The app value(s) from theme.css as text, or undefined.
 * @param {readonly Declaratie[]} app
 * @param {string} token
 * @param {string} pad
 */
function appWaarde(app, token, pad) {
  // Light is on `:root` or on `:root, [data-app-theme]` (component tokens, spec app-thema).
  const licht = app.find((decl) => decl.naam === token && isRootBlok(decl.selector));
  const donker = waardeVan(app, token, DARK);
  const delen = [
    ...(licht === undefined ? [] : [`${licht.waarde} (${pad}:${String(licht.regel)})`]),
    ...(donker === undefined ? [] : [`donker ${donker.waarde} (${pad}:${String(donker.regel)})`]),
  ];
  return delen.length === 0 ? undefined : delen.join('; ');
}

/**
 * Tokens per group with class, default (light/dark), app value and source; an app override of a known token without a
 * group under `overig`, theme.css names that are not in semantic.css under `onbekend`.
 * @param {{ semantic: string, components: string, index: string, theme: string | null }} css
 * @param {{ semantic: string, components: string, theme: string }} paden
 * @returns {Record<string, TokenItem[]>}
 */
export function tokenOverzicht(css, paden) {
  const semantic = cssDeclaraties(css.semantic);
  const components = cssDeclaraties(css.components);
  const theme = cssDeclaraties(css.index).filter((decl) => decl.selector === '@theme inline');
  const app = css.theme === null ? [] : cssDeclaraties(css.theme);
  const koppeling = themaKoppelingen(theme, components);
  /** @type {Record<string, TokenItem[]>} */
  const groepen = Object.fromEntries([...TOKEN_GROEPEN, 'overig'].map((groep) => [groep, []]));
  const bronnen = [
    { decls: semantic, pad: paden.semantic, semantisch: true },
    { decls: components, pad: paden.components, semantisch: false },
  ];
  for (const { decls, pad, semantisch } of bronnen) {
    for (const decl of decls.filter((item) => item.selector === ':root')) {
      const gekoppeld = koppeling.get(decl.naam);
      const eigen = semantisch ? appWaarde(app, decl.naam, paden.theme) : undefined;
      // Known but without a group (`--radius`): only visible when the app overrides it.
      const groep = gekoppeld?.groep ?? (eigen === undefined ? undefined : 'overig');
      if (groep === undefined) continue;
      const donker = semantisch ? waardeVan(semantic, decl.naam, DARK) : undefined;
      groepen[groep]?.push({
        token: decl.naam,
        klassen: gekoppeld?.klassen ?? [],
        licht: decl.waarde,
        ...(donker === undefined ? {} : { donker: donker.waarde }),
        ...(eigen === undefined ? {} : { app: eigen }),
        bron: `${pad}:${String(decl.regel)}`,
      });
    }
  }
  groepen['componenten'] = components
    .filter((decl) => isRootBlok(decl.selector) && !decl.naam.startsWith('--layer-'))
    .map((decl) => {
      const eigen = appWaarde(app, decl.naam, paden.theme);
      return {
        token: decl.naam,
        laag: 'component',
        component: componentVan(decl.naam),
        standaard: decl.waarde,
        klassen: koppeling.get(decl.naam)?.klassen ?? [],
        licht: decl.waarde,
        ...(eigen === undefined ? {} : { app: eigen }),
        bron: `${paden.components}:${String(decl.regel)}`,
      };
    });
  // An override of a component token in theme.css is no typo.
  const bekend = new Set([...semantic, ...components].map((decl) => decl.naam));
  groepen['onbekend'] = app
    .filter((decl) => !bekend.has(decl.naam))
    .map((decl) => ({
      token: decl.naam,
      klassen: [],
      licht: decl.waarde,
      bron: `${paden.theme}:${String(decl.regel)}`,
    }));
  return groepen;
}

/**
 * Text form: one line per token with labelled fields.
 * @param {Record<string, readonly TokenItem[]>} groepen
 */
export function tokensTekst(groepen) {
  return Object.fromEntries(
    Object.entries(groepen).map(([groep, items]) => [
      groep,
      items.map(({ token, klassen, licht, donker, app, bron, laag, component }) =>
        [
          token,
          ...(laag === undefined ? [] : [`laag ${laag}`]),
          ...(component === undefined ? [] : [`component ${component}`]),
          `klasse ${klassen.length === 0 ? '(geen)' : klassen.join(', ')}`,
          `standaard ${licht}`,
          ...(donker === undefined ? [] : [`donker ${donker}`]),
          ...(app === undefined ? [] : [`app ${app}`]),
          bron,
        ].join(' · '),
      ),
    ]),
  );
}

// Integrations (spec koppeling-agentlaag): the registry of the app and per trait which values have a building block. The
// catalogue comes from core (integrationTraitCatalog), so no second list here.

const REGISTER = 'src/api/integrations/index.ts';
const KENMERKEN = /** @type {const} */ (['auth', 'direction', 'cadence', 'sensitivity', 'cost', 'source']);

/** @param {readonly string[]} values */
const opsomming = (values) => (values.length === 0 ? '(geen)' : values.join(', '));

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
    kop: `register ${REGISTER}; ontbreekt = geen bouwsteen: stop, skill nieuwe-koppeling`,
    inhoud: {
      geregistreerd: geregistreerd.map(
        ({ naam, hosts, kenmerken: k }) =>
          `${naam} · hosts: ${hosts.join(', ')} · ${KENMERKEN.map((key) => `${key}=${waarde(k[key])}`).join(' ')}`,
      ),
      kenmerken: kenmerken.map(
        ({ kenmerk, lijst, gebouwd, ontbreekt }) =>
          `${kenmerk}${lijst ? ' (lijst)' : ''} · gebouwd: ${opsomming(gebouwd)} · ontbreekt: ${opsomming(ontbreekt)}`,
      ),
    },
  };
}
