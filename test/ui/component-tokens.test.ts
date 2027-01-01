import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { currentTokens, declaredTokens, resolveTokens, type Mode } from './token-resolve.ts';

// Spec app-thema, part A. The baseline (test/ui/fixtures/tokens-for-app-theme.json) was recorded on main before the build:
// every token of the three layers with its resolved value, light and dark. New tokens may be added; an existing token
// keeps its name and resolved value, also when the text of the declaration changes.
const fixture: unknown = JSON.parse(
  readFileSync(path.join(import.meta.dirname, 'fixtures/tokens-for-app-theme.json'), 'utf8'),
);

function baseline(mode: Mode): Record<string, string> {
  if (typeof fixture !== 'object' || fixture === null || !(mode in fixture)) throw new Error(`baseline lacks ${mode}`);
  const values: unknown = Object.entries(fixture).find(([key]) => key === mode)?.[1];
  if (typeof values !== 'object' || values === null) throw new Error(`baseline ${mode} is not an object`);
  return Object.fromEntries(Object.entries(values).map(([name, value]) => [name, String(value)]));
}

const current = currentTokens();

describe.each<Mode>(['light', 'dark'])('baseline tokens (%s)', (mode) => {
  test('app-thema/AC-19: every token from the baseline still exists with the same name and resolved value', () => {
    const expected = baseline(mode);
    const actual = Object.fromEntries(Object.keys(expected).map((name) => [name, current[mode][name] ?? '(missing)']));
    expect(actual).toStrictEqual(expected);
  });

  test('app-thema/AC-19: the baseline covers all three layers, also --control-h, --focus-ring-* and --qr-*', () => {
    const names = Object.keys(baseline(mode));
    for (const name of [
      '--p-white',
      '--primary',
      '--control-h',
      '--focus-ring-width',
      '--focus-ring-offset',
      '--qr-dark',
    ])
      expect(names).toContain(name);
  });
});

describe('the resolver itself', () => {
  test('app-thema/AC-19: max(var(--density-focus-ring), 2px) with 2px resolves to 2px, equal to the current value', () => {
    const css = ':root { --density-focus-ring: 2px; --focus-ring-width: max(var(--density-focus-ring), 2px); }';
    expect(resolveTokens(css, 'light')['--focus-ring-width']).toBe('2px');
  });

  test('dark overrides light, also through a var() chain and on a shared selector', () => {
    const css = ":root, [data-app-theme] { --a: var(--b); --b: red; } [data-theme='dark'] { --b: blue; }";
    expect(resolveTokens(css, 'light')['--a']).toBe('red');
    expect(resolveTokens(css, 'dark')['--a']).toBe('blue');
  });

  // A :root override of the app (after semantic.css) also wins in dark, as in the browser.
  test('a later :root rule wins over an earlier dark rule (source order, equal specificity)', () => {
    const css = ":root { --bg: black; } [data-theme='dark'] { --bg: navy; } :root { --bg: white; }";
    expect(resolveTokens(css, 'light')['--bg']).toBe('white');
    expect(resolveTokens(css, 'dark')['--bg']).toBe('white');
  });

  test('another function or mixed units stay literal', () => {
    const css = ':root { --x: 1rem; --y: max(var(--x), 44px); --z: calc(var(--x) * 2); }';
    expect(resolveTokens(css, 'light')).toMatchObject({ '--y': 'max(1rem, 44px)', '--z': 'calc(1rem * 2)' });
  });
});

// --- app-thema/AC-3: fixed list of component names, at most ten or six tokens per component --------------------------
const root = path.join(import.meta.dirname, '../..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');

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
] as const;
const BASE_GROUPS = ['focus-ring', 'layer', 'qr'] as const;
const WIDE: readonly string[] = ['button', 'dialog', 'card', 'shell'];
const maxTokens = (component: string) => (WIDE.includes(component) ? 10 : 6);

// The longest name wins (`--focus-ring-width` belongs to focus-ring); `--control-h` counts for control.
function componentOf(token: string): string | undefined {
  return [...COMPONENTS, ...BASE_GROUPS]
    .filter((name) => token.startsWith(`--${name}-`))
    .sort((a, b) => b.length - a.length)[0];
}

function componentTokenProblems(tokens: readonly string[]): string[] {
  const unknown = tokens.filter((token) => componentOf(token) === undefined).map((token) => `unknown prefix: ${token}`);
  const counts = new Map<string, number>();
  for (const token of tokens) {
    const name = componentOf(token);
    if (name !== undefined && !BASE_GROUPS.some((group) => group === name))
      counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const tooMany = [...counts]
    .filter(([name, count]) => count > maxTokens(name))
    .map(([name, count]) => `${name} has ${String(count)} tokens (at most ${String(maxTokens(name))})`);
  return [...unknown, ...tooMany];
}

const componentTokens = [...declaredTokens(read('src/core/web/styles/components.css'), 'light').keys()];

describe('app-thema/AC-3: component tokens in components.css', () => {
  const many = (component: string, count: number) =>
    Array.from({ length: count }, (_, index) => `--${component}-${String(index)}`);

  test('app-thema/AC-3: every token belongs to a component from the list, within the limit of its component', () => {
    expect(componentTokens).toContain('--button-radius');
    expect(componentTokenProblems(componentTokens)).toStrictEqual([]);
  });

  test.each(['button', 'dialog', 'card', 'shell'])('app-thema/AC-3: %s may have ten tokens, not eleven', (name) => {
    expect(componentTokenProblems(many(name, 10))).toStrictEqual([]);
    expect(componentTokenProblems(many(name, 11))).toStrictEqual([`${name} has 11 tokens (at most 10)`]);
  });

  test.each(['control', 'table', 'badge', 'tabs', 'notice', 'toast', 'meter', 'skeleton'])(
    'app-thema/AC-3: %s may have six tokens, not seven',
    (name) => {
      expect(componentTokenProblems(many(name, 6))).toStrictEqual([]);
      expect(componentTokenProblems(many(name, 7))).toStrictEqual([`${name} has 7 tokens (at most 6)`]);
    },
  );

  test('app-thema/AC-3: an unknown prefix fails and names the token', () => {
    expect(componentTokenProblems(['--knop-radius'])).toStrictEqual(['unknown prefix: --knop-radius']);
  });

  test('app-thema/AC-3: the base groups focus-ring, layer and qr do not count toward a limit', () => {
    expect(componentTokenProblems([...many('layer', 11), '--focus-ring-width', '--qr-dark'])).toStrictEqual([]);
  });
});

// --- app-thema/AC-4: the recipes use only the component token class for their token properties --------------
// Source test on the recipe text: the classes appear as separate words; a variant (`aria-…:`, `[&_tr]:`) does not count.
const RADIUS = /^rounded(-(none|xs|sm|md|lg|xl|2xl|3xl|full))?$/;
const SHADOW = /^shadow(-(2xs|xs|sm|md|lg|xl|2xl|none))?$/;
const WEIGHT = /^font-(thin|light|normal|medium|semibold|bold)$/;
const BORDER = /^border(-\d+)?$/;
const CASE = /^(uppercase|lowercase|capitalize|normal-case)$/;
const PX = /^px-([1-9][\d.]*|px)$/;
const PY = /^py-([1-9][\d.]*|px)$/;
const MAX_W = /^max-w-(3xs|2xs|xs|sm|md|lg|xl|[2-7]xl)$/;
// Part E: the press comes from the token classes; `scale-100` (no press on a disabled button) is the only fixed scale.
const SCALE = /^scale-(?!100$)/;
const HEIGHT = /^h-(\d[\d.]*|px|\[.*\])$/;

interface Recipe {
  readonly file: string;
  readonly required: readonly string[];
  readonly forbidden: readonly RegExp[];
}

const CONTROL_FORBIDDEN = [RADIUS, BORDER, PX, /^bg-background$/, /^text-foreground$/];
const RECIPES: readonly Recipe[] = [
  {
    file: 'button-recipe.ts',
    required: [
      'rounded-button',
      'font-button',
      'px-button-x',
      'border-button',
      'shadow-button',
      'case-button',
      'press-button',
      'press-button-icon',
      'scale-100',
    ],
    forbidden: [RADIUS, WEIGHT, PX, BORDER, SHADOW, CASE, SCALE],
  },
  {
    file: 'input.tsx',
    required: ['min-h-control', 'rounded-control', 'border-control', 'bg-control', 'text-control', 'px-control-x'],
    forbidden: CONTROL_FORBIDDEN,
  },
  { file: 'select.tsx', required: ['inputBase'], forbidden: CONTROL_FORBIDDEN },
  { file: 'textarea.tsx', required: ['inputBase'], forbidden: CONTROL_FORBIDDEN },
  // These fields render <Input> (and with it inputBase); their other classes belong to the option list or the button beside it.
  { file: 'combobox.tsx', required: ['<Input'], forbidden: [] },
  { file: 'date-input.tsx', required: ['<Input'], forbidden: [] },
  { file: 'password-input.tsx', required: ['<Input'], forbidden: [] },
  {
    file: 'card.tsx',
    required: ['rounded-card', 'shadow-card', 'border-card-width', 'py-card-y'],
    forbidden: [RADIUS, SHADOW, BORDER, PY],
  },
  {
    file: 'dialog.tsx',
    required: ['rounded-dialog', 'shadow-dialog', 'max-w-dialog', 'border-dialog'],
    forbidden: [RADIUS, SHADOW, MAX_W, BORDER],
  },
  {
    file: 'table.tsx',
    required: ['bg-table-header', 'text-table-header', 'border-table-row', 'py-table-cell-y'],
    forbidden: [/^bg-muted$/, /^text-muted-foreground$/, /^border-b(-\d+)?$/, PY],
  },
  { file: 'status-badge.tsx', required: ['rounded-badge', 'font-badge'], forbidden: [RADIUS, WEIGHT] },
  { file: 'tabs.tsx', required: ['rounded-tabs', 'tabs-line'], forbidden: [RADIUS] },
  { file: 'notice.tsx', required: ['rounded-notice', 'border-notice'], forbidden: [RADIUS, BORDER] },
  {
    file: 'toast.tsx',
    required: ['rounded-toast', 'shadow-toast', 'border-toast'],
    forbidden: [RADIUS, SHADOW, BORDER],
  },
  { file: 'meter.tsx', required: ['h-meter', 'meter-track'], forbidden: [HEIGHT] },
];

function classWords(source: string): string[] {
  const code = source.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  return code.split(/[\s'"`,()]+/).map((word) => word.split(':').at(-1) ?? word);
}

function recipeProblems(recipe: Recipe, source: string): string[] {
  const words = classWords(source);
  const missing = recipe.required.filter((name) => !words.includes(name)).map((name) => `missing ${name}`);
  const fixed = words
    .filter((word) => recipe.forbidden.some((pattern) => pattern.test(word)))
    .map((word) => `fixed class ${word}`);
  return [...missing, ...fixed];
}

describe('app-thema/AC-4: recipes of the first set', () => {
  test.each(RECIPES)('app-thema/AC-4: $file uses only component token classes', (recipe) => {
    expect(recipeProblems(recipe, read(`src/core/web/ui/${recipe.file}`))).toStrictEqual([]);
  });

  test('app-thema/AC-4: a fixed radius or a semantic color in a recipe fails', () => {
    const card = RECIPES.find((recipe) => recipe.file === 'card.tsx');
    const table = RECIPES.find((recipe) => recipe.file === 'table.tsx');
    if (card === undefined || table === undefined) throw new Error('recipes missing');
    expect(recipeProblems(card, "cn('rounded-lg border-card-width shadow-card py-card-y')")).toStrictEqual([
      'missing rounded-card',
      'fixed class rounded-lg',
    ]);
    expect(recipeProblems(table, "'bg-muted text-table-header border-table-row py-table-cell-y'")).toStrictEqual([
      'missing bg-table-header',
      'fixed class bg-muted',
    ]);
  });

  test('app-thema/AC-4: a fixed border width in dialog or toast fails, also next to the token class', () => {
    const dialog = RECIPES.find((recipe) => recipe.file === 'dialog.tsx');
    const toast = RECIPES.find((recipe) => recipe.file === 'toast.tsx');
    if (dialog === undefined || toast === undefined) throw new Error('recipes missing');
    expect(recipeProblems(dialog, "'rounded-dialog shadow-dialog max-w-dialog border-dialog border'")).toStrictEqual([
      'fixed class border',
    ]);
    const tones = "'rounded-toast shadow-toast border-toast' : 'rounded-toast shadow-toast border-2'";
    expect(recipeProblems(toast, tones)).toStrictEqual(['fixed class border-2']);
  });

  test('app-thema/AC-4: a fixed scale in the button recipe or a fixed height in the meter fails', () => {
    const button = RECIPES.find((recipe) => recipe.file === 'button-recipe.ts');
    const meter = RECIPES.find((recipe) => recipe.file === 'meter.tsx');
    if (button === undefined || meter === undefined) throw new Error('recipes missing');
    const classes = button.required.join(' ');
    expect(recipeProblems(button, `'${classes}'`)).toStrictEqual([]);
    expect(recipeProblems(button, `'${classes} motion-safe:active:scale-96'`)).toStrictEqual(['fixed class scale-96']);
    expect(recipeProblems(meter, "'h-meter meter-track' 'h-full'")).toStrictEqual([]);
    expect(recipeProblems(meter, "'h-meter meter-track h-3.5'")).toStrictEqual(['fixed class h-3.5']);
  });
});

// --- app-thema/AC-6: a primitive token is never the target of an assignment in theme.css ----------------------------
function primitiveTargets(css: string): string[] {
  const code = css.replace(/\/\*[\s\S]*?\*\//g, '');
  return [...code.matchAll(/(--p-[\w-]+)\s*:/g)].map((match) => match[1] ?? '');
}

describe('app-thema/AC-6: theme.css', () => {
  test('app-thema/AC-6: theme.css sets no primitive token (--p-*); as a value it may appear', () => {
    expect(primitiveTargets(read('src/web/styles/theme.css'))).toStrictEqual([]);
    expect(primitiveTargets(':root { --primary: var(--p-blue-600); }')).toStrictEqual([]);
  });

  test('app-thema/AC-6: a theme.css with --p-blue-700 as a target fails and names the token', () => {
    expect(primitiveTargets(':root { --p-blue-700: oklch(0.5 0.2 260); }')).toStrictEqual(['--p-blue-700']);
  });
});
