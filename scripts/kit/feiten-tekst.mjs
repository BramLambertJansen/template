// Pure delen van scripts/kit/feiten.mjs: plafonds voor ADR's, specs en fase, volgende nummers, fase uit de roadmap en de
// tekstweergave.
// Geen bestandstoegang, zodat test/scripts/feiten.test.ts ze met invoer als tekst kan toetsen.
import { isSectionHeading, NO_PHASE, PHASE_REFS } from './roadmap-words.mjs';

const ROADMAP = 'docs/roadmap.md';

/** @typedef {{ nummer: string, titel: string, status: string }} Adr */
/** @typedef {{ spec: string, status: string }} Spec */

/** @param {string} status */
function isHistorisch(status) {
  return status === 'vervallen' || status.startsWith('vervangen door');
}

/**
 * Het volgende vrije nummer van één ADR-map, over de volledige lijst (ook vervangen en vervallen ADR's, en dubbele nummers).
 * Nummers tellen per map (ADR 0089 punt 6).
 * @param {readonly { nummer: string }[]} list
 */
export function nextAdr(list) {
  return String(Math.max(0, ...list.map((adr) => Number(adr.nummer))) + 1).padStart(4, '0');
}

const ADR_GETOOND = 10;
const SPEC_OPEN = ['voorstel', 'goedgekeurd'];
const VOLGENDE_GETOOND = 5;

/**
 * Standaard de voorgestelde (en onbekende) ADR's en de tien geaccepteerde met het hoogste nummer, plus één telregel; `alle` toont
 * de volledige lijst (meting-stuurt/AC-5). Zo groeit de uitvoer niet met elk nieuw ADR (R-DOC-09).
 * De lijst is van één map; `volgende` is het vrije nummer van die map.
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

/** Een spec die nog bouw vraagt: `voorstel`, `goedgekeurd` of `deels <n>/<m>` (ADR 0104). @param {string} status */
const isOpen = (status) => SPEC_OPEN.includes(status) || status.startsWith('deels ');

/**
 * Standaard alleen specs op `voorstel`, `goedgekeurd` en deels gebouwd, plus één regel met het aantal per andere status (de
 * stand `gebouwd` en `vervallen`); `alle` toont de volledige lijst (meting-stuurt/AC-5, gebouwd-zonder-nummer/AC-25).
 * @param {readonly Spec[]} list
 * @param {boolean} alle
 * @param {string} [map] de map van deze lijst, voor de telregel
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

/** De regel onder `specs` als een getoonde spec een roadmap-id noemt (roadmap/AC-18, leerpunt #1076). */
export const SPECS_ROADMAP =
  'wordt een spec met een roadmap-id (ST-nn, roadmap stuk n) in je PR volledig gebouwd, dan moet docs/roadmap.md mee (beschermd: neem het op in het akkoordverzoek)';

/**
 * Eén rij in de tekstvorm: naam en statuskolom, plus het roadmap-id bij een spec die nog bouw vraagt (roadmap/AC-18).
 * @param {unknown} rij @returns {unknown}
 */
function specsRij(rij) {
  if (typeof rij !== 'object' || rij === null || !('spec' in rij) || !('status' in rij)) return rij;
  const { spec, status } = rij;
  const roadmap = 'roadmap' in rij && typeof status === 'string' && isOpen(status) ? rij.roadmap : undefined;
  return roadmap === undefined ? { spec, status } : { spec, status, roadmap };
}

/**
 * De tekstvorm van de sectie `specs`: per spec alleen naam en statuskolom; `stand`, `gebouwd` en `levend` staan alleen in
 * `--json` (gebouwd-zonder-nummer/AC-25), zodat de tekst niet met de AC-dekking groeit. Een spec die nog bouw vraagt en een
 * roadmap-id noemt, toont dat id; dan volgt één regel `roadmap:` (roadmap/AC-18), zodat docs/roadmap.md vooraf in het
 * akkoordverzoek komt en niet pas bij check:roadmap in de pre-push.
 * @param {unknown} sectie de uitvoer van `lezerSecties(…).specs()`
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
 * Eén sectie met een kop per map (templateregime/AC-11): de lijst onder de mapnaam, de telregel onder `overig <map>`. Zo blijft
 * elke lijst een eigen lijst in de tekstweergave.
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
 * Componenten als tekst: varianten als `prop=a|b`, `publiek`/`intern` als label, importnaam alleen als die afwijkt.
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
 * Regels van een `## kop`-sectie, met het regelnummer (1-based) in het bestand.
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
 * De fase van een roadmap-item uit zijn eerste regel (ook voor check:roadmap, meting-stuurt/AC-7). "uit fase N" noemt een
 * herkomst, geen fase; een item zonder fase (NO_PHASE) wint van een nummer; een kale `stuk X` is fase 1.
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
  // De stukken staan onder "### Fase 1 — Fundament" in de roadmap.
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
 * Open items (`- [ ]`) van één roadmapsectie met titel, fase, genoemde specs en regelnummer.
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
 * Wat de reviewer nodig heeft om de fase te kiezen (docs/dod.md:3) zonder de hele roadmap te lezen: alles onder "Nu", de eerste
 * vijf onder "Volgende" en een telregel; `alle` toont alles (meting-stuurt/AC-5).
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
  // Een lege lijst blijft zichtbaar: een permissie zonder rollen is informatie (de tester leidt de verboden rollen af).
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

// Tokens (spec semantische-tokens, 3c): alleen CSS als tekst, geen Tailwind of TypeScript. Groepen en klassen volgen uit
// de toewijzingen in `@theme inline` (index.css), de standaard uit semantic.css of components.css, de app-waarde uit
// theme.css.

/** @typedef {{ selector: string, naam: string, waarde: string, regel: number }} Declaratie */
/** @typedef {{ token: string, klassen: string[], licht: string, donker?: string, app?: string, bron: string, laag?: string, component?: string, standaard?: string }} TokenItem */

const TOKEN_GROEPEN = ['kleur', 'typografie', 'dichtheid', 'lagen', 'beweging'];
const DARK = "[data-theme='dark']";

// Componenttokens (spec app-thema, deel A): de vaste lijst componentnamen; `focus-ring`, `layer` en `qr` zijn basisgroepen.
const COMPONENTEN = ['button', 'control', 'card', 'dialog', 'table', 'badge', 'tabs', 'notice', 'toast', 'shell'];
const BASISGROEPEN = ['focus-ring', 'layer', 'qr'];
// Een componenttoken van de eerste set krijgt zijn eigen klassen; `--control-h` blijft naar `--density-control` wijzen.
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

// Volgorde telt: de langste namespace eerst (`--font-weight-` vóór `--font-`).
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
 * Declaraties van custom properties met het innerste blok als selector; een waarde over meer regels wordt samengevoegd.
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
 * Groep en klassen per token uit `@theme inline`; een verwijzing via een componenttoken
 * (`--spacing-control: var(--control-h)` → `--density-control`) volgt één stap.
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
 * De app-waarde(n) uit theme.css als tekst, of undefined.
 * @param {readonly Declaratie[]} app
 * @param {string} token
 * @param {string} pad
 */
function appWaarde(app, token, pad) {
  // Licht staat op `:root` of op `:root, [data-app-theme]` (componenttokens, spec app-thema).
  const licht = app.find((decl) => decl.naam === token && isRootBlok(decl.selector));
  const donker = waardeVan(app, token, DARK);
  const delen = [
    ...(licht === undefined ? [] : [`${licht.waarde} (${pad}:${String(licht.regel)})`]),
    ...(donker === undefined ? [] : [`donker ${donker.waarde} (${pad}:${String(donker.regel)})`]),
  ];
  return delen.length === 0 ? undefined : delen.join('; ');
}

/**
 * Tokens per groep met klasse, standaard (licht/donker), app-waarde en bron; een app-override van een bekend token
 * zonder groep onder `overig`, theme.css-namen die niet in semantic.css staan onder `onbekend`.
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
      // Bekend maar zonder groep (`--radius`): alleen zichtbaar als de app het overschrijft.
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
  // Een override van een componenttoken in theme.css is geen tikfout.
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
 * Tekstvorm: één regel per token met gelabelde velden.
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

// Koppelingen (spec koppeling-agentlaag): het register van de app en per kenmerk welke waarden een bouwsteen hebben. De
// catalogus komt uit core (integrationTraitCatalog), dus geen tweede lijst hier.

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
