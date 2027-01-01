#!/usr/bin/env node
// The token listing of the design system: `node scripts/tokens.mjs [--json]`. Product code: imports only `node:`
// modules, nothing from rails/, scripts/kit/, .claude/ or .kit/ (repo split, decoupling step). `facts.mjs tokens` is
// a view on the same functions, so there is one source (test/scripts/tokens-module.test.ts).
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Tokens (spec semantische-tokens, 3c): only CSS as text, no Tailwind or TypeScript. Groups and classes follow from the
// assignments in `@theme inline` (index.css), the default from semantic.css or components.css, the app value from
// theme.css.

/** @typedef {{ selector: string, name: string, value: string, line: number }} Declaration */
/** @typedef {{ token: string, classes: string[], light: string, dark?: string, app?: string, source: string, layer?: string, component?: string, standard?: string }} TokenItem */

const TOKEN_GROUPS = ['color', 'typography', 'density', 'layers', 'motion'];
const DARK = "[data-theme='dark']";

// Semantic tokens that a base rule of index.css reads instead of a class: listed all the same.
/** @type {readonly [string, { group: string, classes: string[] }][]} */
const BASE_RULE_TOKENS = [['--font-family-heading', { group: 'typography', classes: [] }]];

// Component tokens (spec app-thema, part A): the fixed list of component names; `focus-ring`, `layer` and `qr` are base groups.
const COMPONENTS = [
  'button',
  'control',
  'card',
  'dialog',
  'table',
  'badge',
  'tabs',
  'notice',
  'toast',
  'shell',
  'meter',
  'skeleton',
];
const BASE_GROUPS = ['focus-ring', 'layer', 'qr'];
// A component token of the first set gets its own classes; `--control-h` keeps pointing to `--density-control`.
const OWN_CLASS = new RegExp(`^--(${COMPONENTS.join('|')})-`);

/** @param {string} token */
function componentOf(token) {
  return (
    [...COMPONENTS, ...BASE_GROUPS]
      .filter((name) => token.startsWith(`--${name}-`))
      .sort((a, b) => b.length - a.length)[0] ?? '(unknown)'
  );
}

/** @param {string} selector */
const isRootBlock = (selector) => selector === ':root' || selector === '[data-app-theme]';

// Order counts: the longest namespace first (`--font-weight-` before `--font-`).
/** @type {readonly { prefix: RegExp, group: string, classes: (name: string) => string[] }[]} */
const NAMESPACES = [
  { prefix: /^--color-(.+)$/, group: 'color', classes: (n) => [`bg-${n}`, `text-${n}`, `border-${n}`] },
  { prefix: /^--font-weight-(.+)$/, group: 'typography', classes: (n) => [`font-${n}`] },
  { prefix: /^--font-(sans|mono)$/, group: 'typography', classes: (n) => [`font-${n}`] },
  { prefix: /^--text-(\w+?)(?:--line-height)?$/, group: 'typography', classes: (n) => [`text-${n}`] },
  { prefix: /^--spacing$/, group: 'density', classes: () => ['p-*', 'm-*', 'gap-*'] },
  { prefix: /^--spacing-(.+)$/, group: 'density', classes: (n) => [`min-h-${n}`, `h-${n}`] },
  { prefix: /^--z-index-(.+)$/, group: 'layers', classes: (n) => [`z-${n}`] },
  { prefix: /^--transition-duration-(.+)$/, group: 'motion', classes: (n) => [`duration-${n}`] },
  { prefix: /^--ease-(.+)$/, group: 'motion', classes: (n) => [`ease-${n}`] },
];

/**
 * Declarations of custom properties with the innermost block as selector; a value over several lines is joined.
 * @param {string} text
 * @returns {Declaration[]}
 */
export function cssDeclarations(text) {
  /** @type {string[]} */
  const stack = [];
  /** @type {Declaration[]} */
  const out = [];
  /** @type {Declaration | null} */
  let open = null;
  text
    .replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '))
    .split('\n')
    .forEach((line, index) => {
      if (open !== null) {
        open.value = `${open.value} ${line.trim()}`.trim();
      } else {
        const block = /^\s*([^{}]+?)\s*\{\s*$/.exec(line);
        if (block !== null) stack.push(block[1] ?? '');
        if (/^\s*\}\s*$/.test(line)) stack.pop();
        const decl = /^\s*(--[\w-]+)\s*:\s*(.*)$/.exec(line);
        if (decl === null) return;
        open = { selector: stack.at(-1) ?? '', name: decl[1] ?? '', value: (decl[2] ?? '').trim(), line: index + 1 };
        out.push(open);
      }
      if (open?.value.endsWith(';')) {
        open.value = open.value.slice(0, -1).trim();
        open = null;
      }
    });
  return out;
}

/**
 * Group and classes per token from `@theme inline`; a reference via a component token
 * (`--spacing-control: var(--control-h)` → `--density-control`) follows one step.
 * @param {readonly Declaration[]} theme
 * @param {readonly Declaration[]} components
 */
function themeLinks(theme, components) {
  /** @type {Map<string, { group: string, classes: string[] }>} */
  const integration = new Map(BASE_RULE_TOKENS);
  for (const { name, value } of theme) {
    const ns = NAMESPACES.map((space) => ({ space, match: space.prefix.exec(name) })).find(({ match }) => match);
    const target = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
    if (ns === undefined || ns.match === null || target === undefined) continue;
    const via = components.find((decl) => decl.name === target);
    const follow = via !== undefined && (target === '--control-h' || !OWN_CLASS.test(target));
    const token = follow ? (/var\((--[\w-]+)\)/.exec(via.value)?.[1] ?? target) : target;
    const classes = [...(integration.get(token)?.classes ?? []), ...ns.space.classes(ns.match[1] ?? '')];
    integration.set(token, { group: ns.space.group, classes: [...new Set(classes)] });
  }
  return integration;
}

/**
 * @param {readonly Declaration[]} decls
 * @param {string} token
 * @param {string} selector
 */
function valueFor(decls, token, selector) {
  return decls.find((decl) => decl.name === token && decl.selector === selector);
}

/**
 * The app value(s) from theme.css as text, or undefined.
 * @param {readonly Declaration[]} app
 * @param {string} token
 * @param {string} path
 */
function appValue(app, token, path) {
  // Light is on `:root` or on `:root, [data-app-theme]` (component tokens, spec app-thema).
  const light = app.find((decl) => decl.name === token && isRootBlock(decl.selector));
  const dark = valueFor(app, token, DARK);
  const parts = [
    ...(light === undefined ? [] : [`${light.value} (${path}:${String(light.line)})`]),
    ...(dark === undefined ? [] : [`dark ${dark.value} (${path}:${String(dark.line)})`]),
  ];
  return parts.length === 0 ? undefined : parts.join('; ');
}

/**
 * Tokens per group with class, default (light/dark), app value and source; an app override of a known token without a
 * group under `other`, theme.css names that are not in semantic.css under `unknown`.
 * @param {{ semantic: string, components: string, index: string, theme: string | null }} css
 * @param {{ semantic: string, components: string, theme: string }} paths
 * @returns {Record<string, TokenItem[]>}
 */
export function tokenOverview(css, paths) {
  const semantic = cssDeclarations(css.semantic);
  const components = cssDeclarations(css.components);
  const theme = cssDeclarations(css.index).filter((decl) => decl.selector === '@theme inline');
  const app = css.theme === null ? [] : cssDeclarations(css.theme);
  const integration = themeLinks(theme, components);
  /** @type {Record<string, TokenItem[]>} */
  const groups = Object.fromEntries([...TOKEN_GROUPS, 'other'].map((group) => [group, []]));
  const sources = [
    { decls: semantic, path: paths.semantic, isSemantic: true },
    { decls: components, path: paths.components, isSemantic: false },
  ];
  for (const { decls, path, isSemantic } of sources) {
    for (const decl of decls.filter((item) => item.selector === ':root')) {
      const linked = integration.get(decl.name);
      const own = isSemantic ? appValue(app, decl.name, paths.theme) : undefined;
      // Known but without a group (`--radius`): only visible when the app overrides it.
      const group = linked?.group ?? (own === undefined ? undefined : 'other');
      if (group === undefined) continue;
      const dark = isSemantic ? valueFor(semantic, decl.name, DARK) : undefined;
      groups[group]?.push({
        token: decl.name,
        classes: linked?.classes ?? [],
        light: decl.value,
        ...(dark === undefined ? {} : { dark: dark.value }),
        ...(own === undefined ? {} : { app: own }),
        source: `${path}:${String(decl.line)}`,
      });
    }
  }
  groups['components'] = components
    .filter((decl) => isRootBlock(decl.selector) && !decl.name.startsWith('--layer-'))
    .map((decl) => {
      const own = appValue(app, decl.name, paths.theme);
      return {
        token: decl.name,
        layer: 'component',
        component: componentOf(decl.name),
        standard: decl.value,
        classes: integration.get(decl.name)?.classes ?? [],
        light: decl.value,
        ...(own === undefined ? {} : { app: own }),
        source: `${paths.components}:${String(decl.line)}`,
      };
    });
  // An override of a component token in theme.css is no typo.
  const known = new Set([...semantic, ...components].map((decl) => decl.name));
  groups['unknown'] = app
    .filter((decl) => !known.has(decl.name))
    .map((decl) => ({
      token: decl.name,
      classes: [],
      light: decl.value,
      source: `${paths.theme}:${String(decl.line)}`,
    }));
  return groups;
}

/**
 * Text form: one line per token with labelled fields.
 * @param {Record<string, readonly TokenItem[]>} groups
 */
export function tokensText(groups) {
  return Object.fromEntries(
    Object.entries(groups).map(([group, items]) => [
      group,
      items.map(({ token, classes, light, dark, app, source, layer, component }) =>
        [
          token,
          ...(layer === undefined ? [] : [`layer ${layer}`]),
          ...(component === undefined ? [] : [`component ${component}`]),
          `class ${classes.length === 0 ? '(none)' : classes.join(', ')}`,
          `default ${light}`,
          ...(dark === undefined ? [] : [`dark ${dark}`]),
          ...(app === undefined ? [] : [`app ${app}`]),
          source,
        ].join(' · '),
      ),
    ]),
  );
}

const STYLES = 'src/core/web/styles';
const THEME = 'src/web/styles/theme.css';

/** Tokens only from the CSS (spec semantische-tokens, 3c), read from the worktree (cwd = repo root). */
export function readTokens() {
  const paths = { semantic: `${STYLES}/semantic.css`, components: `${STYLES}/components.css`, theme: THEME };
  const css = {
    semantic: readFileSync(paths.semantic, 'utf8'),
    components: readFileSync(paths.components, 'utf8'),
    index: readFileSync(`${STYLES}/index.css`, 'utf8'),
    theme: existsSync(THEME) ? readFileSync(THEME, 'utf8') : null,
  };
  return tokenOverview(css, paths);
}

/**
 * The items as `--json` prints them, here and in `facts.mjs tokens`. The script is in every app, so code there may read
 * the fields.
 * @param {Record<string, readonly TokenItem[]>} groups
 */
export function jsonForm(groups) {
  return Object.fromEntries(
    Object.entries(groups).map(([group, items]) => [
      group,
      items.map(({ token, classes, light, dark, app, source, layer, component, standard }) => ({
        token,
        classes,
        light,
        dark,
        app,
        source,
        layer,
        component,
        standard,
      })),
    ]),
  );
}

/** The text form of one section: the lines per group. @param {Record<string, readonly string[]>} text */
function textForm(text) {
  return Object.entries(text)
    .map(
      ([group, lines]) => `${group}:\n${lines.length === 0 ? '(none)' : lines.map((line) => `- ${line}`).join('\n')}`,
    )
    .join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const groups = readTokens();
  process.stdout.write(
    process.argv.includes('--json')
      ? `${JSON.stringify({ tokens: jsonForm(groups) }, null, 2)}\n`
      : `## tokens\n${textForm(tokensText(groups))}\n`,
  );
}
