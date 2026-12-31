import { describe, expect, test } from 'vitest';
import { readSrc, themeBlocks, type ThemeBlocks } from './app-themes.ts';
import { contrast, drawn, utilityColors } from './oklch-contrast.ts';
import { resolveTokens, TOKEN_FILES, type Mode, type Tokens } from './token-resolve.ts';

// Spec trial-screen/AC-11: the colors of the kinds and primary against the card and the empty part of a meter, the icon
// on its kind, and the text of an unavailable ActionRow, in the document theme and every theme of theme.css.
const BASE = TOKEN_FILES.map(readSrc).join('\n');
const THEME = readSrc('web/styles/theme.css');
const INDEX = readSrc('core/web/styles/index.css');
const MODES: readonly Mode[] = ['light', 'dark'];
const NO_THEME: ThemeBlocks = { light: new Map(), dark: new Map() };
const FILLS = ['--chart-1', '--chart-2', '--chart-3', '--chart-4', '--primary'] as const;

const block = (selector: string, tokens: ReadonlyMap<string, string>) =>
  [selector, '{', ...[...tokens].map(([name, value]) => `${name}: ${value};`), '}'].join(' ');

function tokensOf(theme: ThemeBlocks, mode: Mode): Tokens {
  const parts = [BASE, THEME, block(':root', theme.light)];
  if (mode === 'dark') parts.push(block("[data-theme='dark']", theme.dark));
  return resolveTokens(parts.join('\n'), mode);
}

function problems(tokens: Tokens): string[] {
  const color = (value: string) => drawn(tokens, value);
  const low = (fg: string, bg: string, min: number) =>
    contrast(color(fg), color(bg)) < min ? [`${fg} on ${bg} < ${String(min)}:1`] : [];
  const unavailable = utilityColors(INDEX, 'row-unavailable');
  return [
    ...FILLS.flatMap((fill) => ['--card', '--muted'].flatMap((bg) => low(`var(${fill})`, `var(${bg})`, 3))),
    ...FILLS.slice(0, 4).flatMap((fill) => low('var(--chart-foreground)', `var(${fill})`, 3)),
    ...low(unavailable?.fg ?? 'no color', unavailable?.bg ?? 'no background', 4.5),
  ];
}

const THEMES: readonly [string, ThemeBlocks][] = [['default', NO_THEME], ...themeBlocks(THEME)];

describe('trial-screen/AC-11: the colors of the kinds stand out in every theme', () => {
  test.each(THEMES.flatMap(([name, theme]) => MODES.map((mode) => [name, mode, theme] as const)))(
    'trial-screen/AC-11: the colors of the kinds stand out (theme %s, %s)',
    (_name, mode, theme) => {
      expect(problems(tokensOf(theme, mode))).toStrictEqual([]);
    },
  );

  test('trial-screen/AC-11: a kind as light as the card fails', () => {
    const faded: ThemeBlocks = { light: new Map([['--chart-3', 'oklch(0.9 0.05 152)']]), dark: new Map() };
    expect(problems(tokensOf(faded, 'light'))).toContain('var(--chart-3) on var(--card) < 3:1');
  });
});
