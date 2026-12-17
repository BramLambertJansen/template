#!/usr/bin/env node
// The token listing of the design system: `node scripts/tokens.mjs [--json]`. Product code: imports only `node:`
// modules, nothing from rails/, scripts/kit/, .claude/ or .kit/ (repo split, decoupling step). `feiten.mjs tokens` is
// a view on the same functions, so there is one source (test/scripts/tokens-module.test.ts).
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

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
          `klasse ${klassen.length === 0 ? '(none)' : klassen.join(', ')}`,
          `standaard ${licht}`,
          ...(donker === undefined ? [] : [`donker ${donker}`]),
          ...(app === undefined ? [] : [`app ${app}`]),
          bron,
        ].join(' · '),
      ),
    ]),
  );
}

const STYLES = 'src/core/web/styles';
const THEME = 'src/web/styles/theme.css';

/** Tokens only from the CSS (spec semantische-tokens, 3c), read from the worktree (cwd = repo root). */
export function leesTokens() {
  const paden = { semantic: `${STYLES}/semantic.css`, components: `${STYLES}/components.css`, theme: THEME };
  const css = {
    semantic: readFileSync(paden.semantic, 'utf8'),
    components: readFileSync(paden.components, 'utf8'),
    index: readFileSync(`${STYLES}/index.css`, 'utf8'),
    theme: existsSync(THEME) ? readFileSync(THEME, 'utf8') : null,
  };
  return tokenOverzicht(css, paden);
}

/** The text form of one section: the lines per group. @param {Record<string, readonly string[]>} tekst */
function tekstVorm(tekst) {
  return Object.entries(tekst)
    .map(
      ([groep, regels]) =>
        `${groep}:\n${regels.length === 0 ? '(none)' : regels.map((regel) => `- ${regel}`).join('\n')}`,
    )
    .join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const groepen = leesTokens();
  process.stdout.write(
    process.argv.includes('--json')
      ? `${JSON.stringify({ tokens: groepen }, null, 2)}\n`
      : `## tokens\n${tekstVorm(tokensTekst(groepen))}\n`,
  );
}
