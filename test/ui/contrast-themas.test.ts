import { describe, expect, test } from 'vitest';
import { themes } from '../../src/web/styles/themes.ts';
import { readSrc, themeBlocks, type ThemeBlocks } from './app-themes.ts';
import { contrast } from './oklch-contrast.ts';
import { resolveTokens, TOKEN_FILES, type Mode } from './token-resolve.ts';

// Spec app-thema/AC-12: every colour pair reaches the contrast in every theme from theme.css, light and dark. A theme is
// computed as a theme on the document: the base (core plus :root from theme.css), then the light theme block, in dark also
// the dark block (which wins, higher specificity). A theme that breaks a pair fails with theme, mode and pair in the message.
const BASE = TOKEN_FILES.map(readSrc).join('\n');
const THEME = readSrc('web/styles/theme.css');
const MODES: readonly Mode[] = ['licht', 'donker'];
type Pair = readonly [string, string];

const block = (selector: string, tokens: ReadonlyMap<string, string>) =>
  [selector, '{', ...[...tokens].map(([name, value]) => [name, ': ', value, ';'].join('')), '}'].join(' ');

function themed(theme: ThemeBlocks, mode: Mode): Record<string, string> {
  const parts = [BASE, THEME, block(':root', theme.licht)];
  if (mode === 'donker') parts.push(block("[data-theme='dark']", theme.donker));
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
  ];
  return [...named, ...components, ...extra];
}

const UI_PAIRS: readonly Pair[] = [
  ['--input', '--background'],
  ['--input', '--card'],
  ['--ring', '--background'],
  ['--ring', '--card'],
];

function modeProblems(name: string, theme: ThemeBlocks, mode: Mode): string[] {
  const tokens = themed(theme, mode);
  const check = (pairs: readonly Pair[], min: number, shown: string) =>
    pairs
      .filter(([fg, bg]) => contrast(tokens[fg] ?? '', tokens[bg] ?? '') < min)
      .map(([fg, bg]) => `theme ${name} (${mode}): ${fg} on ${bg} < ${shown}`);
  return [...check(textPairs(tokens), 4.5, '4,5:1'), ...check(UI_PAIRS, 3, '3:1')];
}

function contrastProblems(css: string): string[] {
  return [...themeBlocks(css)].flatMap(([name, theme]) => MODES.flatMap((mode) => modeProblems(name, theme, mode)));
}

describe('app-thema/AC-12: contrast per theme', () => {
  // No fixed theme names (an app removes or replaces the samples); the failure cases use their own theme `x`.
  test('app-thema/AC-12: the test computes every theme from the registry and knows the pairs', () => {
    expect([...themeBlocks(THEME).keys()].sort()).toStrictEqual(Object.keys(themes).sort());
    expect(textPairs(themed({ licht: new Map(), donker: new Map() }, 'licht'))).toEqual(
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
    expect(problems).toContain('theme x (donker): --foreground on --background < 4,5:1');
    expect(problems.every((problem) => problem.startsWith('theme x (donker):'))).toBe(true);
  });

  test('app-thema/AC-12: a component pair that breaks in one mode of a theme fails only there', () => {
    // zinc-300 on the light --control-bg breaks; on the dark one it does reach 4,5:1.
    const broken = "[data-app-theme='x'] { --control-fg: var(--p-zinc-300); }";
    expect(contrastProblems(broken)).toStrictEqual(['theme x (licht): --control-fg on --control-bg < 4,5:1']);
  });
});
