import { describe, expect, test } from 'vitest';
import { themes } from '../../src/web/styles/themes.ts';
import { readSrc, themeBlocks, type ThemeBlocks } from './app-themes.ts';
import { contrast, drawn, toneColors, utilityColors } from './oklch-contrast.ts';
import { resolveTokens, TOKEN_FILES, type Mode } from './token-resolve.ts';

// Spec app-thema/AC-12: every colour pair reaches the contrast in every theme from theme.css, light and dark. A theme is
// computed as a theme on the document: the base (core plus :root from theme.css), then the light theme block, in dark also
// the dark block (which wins, higher specificity). A theme that breaks a pair fails with theme, mode and pair in the message.
const BASE = TOKEN_FILES.map(readSrc).join('\n');
const THEME = readSrc('web/styles/theme.css');
const MODES: readonly Mode[] = ['light', 'dark'];
type Pair = readonly [string, string];

const block = (selector: string, tokens: ReadonlyMap<string, string>) =>
  [selector, '{', ...[...tokens].map(([name, value]) => [name, ': ', value, ';'].join('')), '}'].join(' ');

function themed(theme: ThemeBlocks, mode: Mode): Record<string, string> {
  const parts = [BASE, THEME, block(':root', theme.light)];
  if (mode === 'dark') parts.push(block("[data-theme='dark']", theme.dark));
  return resolveTokens(parts.join('\n'), mode);
}

// Text on surface (4,5:1): every semantic `--x` with `--x-foreground`, the pairs from contrast.test.ts without that form,
// and every component pair `--<component>-fg` on `--<component>-bg`. UI borders and the focus ring (3:1) as in contrast.test.ts.
function textPairs(tokens: Record<string, string>): Pair[] {
  const names = Object.keys(tokens).filter((name) => !name.startsWith('--p-'));
  const named = names
    .filter((bg) => tokens[`${bg}-foreground`] !== undefined)
    .map((bg): Pair => [`${bg}-foreground`, bg]);
  const components = names
    .filter((bg) => bg.endsWith('-bg') && tokens[bg.replace(/-bg$/, '-fg')] !== undefined)
    .map((bg): Pair => [bg.replace(/-bg$/, '-fg'), bg]);
  const extra: Pair[] = [
    ['--foreground', '--background'],
    ['--muted-foreground', '--background'],
    ['--muted-foreground', '--card'],
    ['--destructive', '--background'],
    ['--destructive', '--card'],
    // text-link/AC-4: the link colour of TextLink.
    ['--primary', '--background'],
    ['--primary', '--card'],
    // A disabled button, and ghost and outline buttons on a popover.
    ['--muted-foreground', '--secondary'],
    ['--foreground', '--popover'],
    ['--muted-foreground', '--popover'],
    ['--destructive', '--popover'],
    // A TextLink in a dialog and in an info notice.
    ['--primary', '--popover'],
    ['--primary', '--secondary'],
  ];
  return [...named, ...components, ...extra];
}

const UI_PAIRS: readonly Pair[] = [
  ['--input', '--background'],
  ['--input', '--card'],
  ['--ring', '--background'],
  ['--ring', '--card'],
  ['--input', '--popover'],
  ['--ring', '--popover'],
];

// What recipes draw with utilities: the soft tones of StatusBadge and Notice, and text on the hover of a table row.
const INDEX = readSrc('core/web/styles/index.css');
const DRAWN: readonly (readonly [string, string, string])[] = [
  ...['status-badge', 'notice'].flatMap((recipe) =>
    toneColors(readSrc(`core/web/ui/${recipe}.tsx`), INDEX).map(
      ({ tone, fg = 'missing', bg = 'missing' }) => [`${recipe} ${tone}`, fg, bg] as const,
    ),
  ),
  ...['--foreground', '--muted-foreground', '--primary', '--destructive'].map(
    (fg) => [`${fg} on a row hover`, `var(${fg})`, utilityColors(INDEX, 'bg-row-hover')?.bg ?? 'missing'] as const,
  ),
];

function drawnProblems(name: string, tokens: Record<string, string>, mode: Mode): string[] {
  return DRAWN.filter(([, fg, bg]) => contrast(drawn(tokens, fg), drawn(tokens, bg)) < 4.5).map(
    ([what]) => `theme ${name} (${mode}): ${what} < 4,5:1`,
  );
}

function modeProblems(name: string, theme: ThemeBlocks, mode: Mode): string[] {
  const tokens = themed(theme, mode);
  const check = (pairs: readonly Pair[], min: number, shown: string) =>
    pairs
      .filter(([fg, bg]) => contrast(tokens[fg] ?? '', tokens[bg] ?? '') < min)
      .map(([fg, bg]) => `theme ${name} (${mode}): ${fg} on ${bg} < ${shown}`);
  return [
    ...check(textPairs(tokens), 4.5, '4,5:1'),
    ...check(UI_PAIRS, 3, '3:1'),
    ...drawnProblems(name, tokens, mode),
  ];
}

function contrastProblems(css: string): string[] {
  return [...themeBlocks(css)].flatMap(([name, theme]) => MODES.flatMap((mode) => modeProblems(name, theme, mode)));
}

// Spec tabs-and-row-actions: the line under the chosen tab, on the page and on a card. A missing token is a problem too.
function indicatorProblems(css: string): string[] {
  return [...themeBlocks(css)].flatMap(([name, theme]) =>
    MODES.flatMap((mode) => {
      const tokens = themed(theme, mode);
      const line = tokens['--tabs-indicator-color'];
      return ['--background', '--card']
        .filter((surface) => line === undefined || contrast(line, tokens[surface] ?? '') < 3)
        .map((surface) => `theme ${name} (${mode}): --tabs-indicator-color on ${surface} < 3:1`);
    }),
  );
}

describe('tabs-and-row-actions/AC-14: the line of the tabs per theme', () => {
  test('tabs-and-row-actions/AC-14: reaches 3:1 on the page and on a card in every theme, light and dark', () => {
    expect(indicatorProblems(THEME)).toStrictEqual([]);
  });

  test('tabs-and-row-actions/AC-14: a theme with a pale line fails with theme, mode and surface', () => {
    const pale = "[data-app-theme='x'] { --tabs-indicator-color: var(--background); }";
    expect(indicatorProblems(pale)).toContain('theme x (light): --tabs-indicator-color on --background < 3:1');
  });
});

// Spec loading-and-messages: the line of a message, on the message and on its track. A missing token is a problem too.
function toastLineProblems(css: string): string[] {
  return [...themeBlocks(css)].flatMap(([name, theme]) =>
    MODES.flatMap((mode) => {
      const tokens = themed(theme, mode);
      const line = tokens['--toast-line-color'];
      return ['--popover', '--secondary']
        .filter((surface) => line === undefined || contrast(line, tokens[surface] ?? '') < 3)
        .map((surface) => `theme ${name} (${mode}): --toast-line-color on ${surface} < 3:1`);
    }),
  );
}

describe('loading-and-messages/AC-39: the line of a message per theme', () => {
  test('loading-and-messages/AC-39: reaches 3:1 on the message and on its track in every theme, light and dark', () => {
    expect(toastLineProblems(THEME)).toStrictEqual([]);
  });

  test('loading-and-messages/AC-39: a theme with a pale line fails with theme, mode and surface', () => {
    const pale = "[data-app-theme='x'] { --toast-line-color: var(--popover); }";
    expect(toastLineProblems(pale)).toContain('theme x (light): --toast-line-color on --popover < 3:1');
  });
});

describe('app-thema/AC-12: contrast per theme', () => {
  // No fixed theme names (an app removes or replaces the samples); the failure cases use their own theme `x`.
  test('app-thema/AC-12: the test computes every theme from the registry and knows the pairs', () => {
    expect([...themeBlocks(THEME).keys()].sort()).toStrictEqual(Object.keys(themes).sort());
    expect(textPairs(themed({ light: new Map(), dark: new Map() }, 'light'))).toEqual(
      expect.arrayContaining([
        ['--foreground', '--background'],
        ['--primary-foreground', '--primary'],
        ['--card-foreground', '--card'],
        ['--control-fg', '--control-bg'],
        ['--table-header-fg', '--table-header-bg'],
      ]),
    );
  });

  test('app-thema/AC-12: every color pair reaches the contrast in every theme, light and dark', () => {
    expect(contrastProblems(THEME)).toStrictEqual([]);
  });

  test('app-thema/AC-12: a theme that breaks one pair fails with theme, mode and pair', () => {
    const broken = "[data-app-theme='x'][data-theme='dark'] { --background: var(--p-zinc-400); }";
    const problems = contrastProblems(broken);
    expect(problems).toContain('theme x (dark): --foreground on --background < 4,5:1');
    expect(problems.every((problem) => problem.startsWith('theme x (dark):'))).toBe(true);
  });

  test('app-thema/AC-12: a component pair that breaks in one mode of a theme fails only there', () => {
    // zinc-300 on the light --control-bg breaks; on the dark one it does reach 4,5:1.
    const broken = "[data-app-theme='x'] { --control-fg: var(--p-zinc-300); }";
    expect(contrastProblems(broken)).toStrictEqual(['theme x (light): --control-fg on --control-bg < 4,5:1']);
  });
});
