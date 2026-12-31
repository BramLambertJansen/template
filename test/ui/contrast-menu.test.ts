import { describe, expect, test } from 'vitest';
import { readSrc, themeBlocks, type ThemeBlocks } from './app-themes.ts';
import { drawn } from './oklch-contrast.ts';
import { resolveTokens, TOKEN_FILES, type Mode, type Tokens } from './token-resolve.ts';

// Spec schillen/AC-28: the see-through surface of the top menu with black or white behind it, and the pairs of the
// current page and of the counters, in the document theme and in every theme of theme.css, light and dark.
const BASE = TOKEN_FILES.map(readSrc).join('\n');
const THEME = readSrc('web/styles/theme.css');
const INDEX = readSrc('core/web/styles/index.css');
const MODES: readonly Mode[] = ['light', 'dark'];
const NO_THEME: ThemeBlocks = { light: new Map(), dark: new Map() };

const block = (selector: string, tokens: ReadonlyMap<string, string>) =>
  [selector, '{', ...[...tokens].map(([name, value]) => [name, ': ', value, ';'].join('')), '}'].join(' ');

function tokensOf(theme: ThemeBlocks, mode: Mode): Tokens {
  const parts = [BASE, THEME, block(':root', theme.light)];
  if (mode === 'dark') parts.push(block("[data-theme='dark']", theme.dark));
  return resolveTokens(parts.join('\n'), mode);
}

// --- Colours -----------------------------------------------------------------------------------------------------------
type Rgb = [number, number, number];

// OKLCH → linear sRGB (Björn Ottosson), as in contrast.test.ts.
function linearRgb(oklch: string): Rgb {
  const match = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(oklch);
  if (match === null) throw new Error(`not an oklch(): ${oklch}`);
  const [l, c, h] = [Number(match[1]), Number(match[2]), (Number(match[3]) * Math.PI) / 180];
  const [a, b] = [c * Math.cos(h), c * Math.sin(h)];
  const [L = 0, M = 0, S = 0] = [
    l + 0.3963377774 * a + 0.2158037573 * b,
    l - 0.1055613458 * a - 0.0638541728 * b,
    l - 0.0894841775 * a - 1.291485548 * b,
  ].map((value) => value ** 3);
  const clamp = (value: number) => Math.min(1, Math.max(0, value));
  return [
    clamp(4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S),
    clamp(-1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S),
    clamp(-0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S),
  ];
}

const encode = (value: number) => (value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055);
const decode = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);

// A colour with this opacity over black (0) or white (1): the browser composites in the encoded sRGB values.
const over = (color: Rgb, opacity: number, behind: 0 | 1): Rgb => {
  const mix = (value: number) => decode(opacity * encode(value) + (1 - opacity) * behind);
  return [mix(color[0]), mix(color[1]), mix(color[2])];
};

const luminance = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

function ratio(fg: Rgb, bg: Rgb): number {
  const [high, low] = [luminance(fg), luminance(bg)].sort((x, y) => y - x);
  return ((high ?? 0) + 0.05) / ((low ?? 0) + 0.05);
}

// --- The surface of the top menu ---------------------------------------------------------------------------------------
// The first rule of the utility is what a browser with blur draws; the fallbacks below it are opaque.
function glass(css: string): { color: string; opacity: number } {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const found =
    /@utility glass \{\s*background-color: color-mix\(in oklab, var\((--[\w-]+)\) ([\d.]+)%, transparent\);/.exec(
      plain,
    );
  if (found === null) throw new Error('no glass utility with a colour mixed into transparent');
  return { color: found[1] ?? '', opacity: Number(found[2]) / 100 };
}

// Text that stands on the surface: the items, "More" and the actions, and the profile button.
const ON_GLASS = ['--sidebar-foreground', '--foreground'] as const;

function glassProblems(tokens: Tokens, css: string): string[] {
  const surface = glass(css);
  const color = linearRgb(tokens[surface.color] ?? '');
  return ON_GLASS.flatMap((name) =>
    ([0, 1] as const)
      .filter((behind) => ratio(linearRgb(tokens[name] ?? ''), over(color, surface.opacity, behind)) < 4.5)
      .map((behind) => `${name} on the surface over ${behind === 0 ? 'black' : 'white'} < 4,5:1`),
  );
}

// --- Current page, counters and headings -------------------------------------------------------------------------------
// The colour stops of the image of the primary button, which the current page draws too.
function stops(tokens: Tokens): string[] {
  const image = tokens['--button-background-image'] ?? '';
  return image.match(/color-mix\([^()]*(\([^()]*\)[^()]*)*\)|oklch\([^)]*\)/g) ?? [];
}

function pairProblems(tokens: Tokens): string[] {
  const pairs: readonly (readonly [string, string])[] = [
    // Current page.
    ['--primary-foreground', 'var(--primary)'],
    ...stops(tokens).map((stop) => ['--primary-foreground', stop] as const),
    // Counter, and the counter on the icon of a collapsed item.
    ['--secondary-foreground', 'var(--secondary)'],
    ['--warning-foreground', 'var(--warning)'],
    // Heading of a group in the column.
    ['--muted-foreground', 'var(--sidebar)'],
  ];
  return pairs
    .filter(([fg, bg]) => ratio(linearRgb(tokens[fg] ?? ''), linearRgb(drawn(tokens, bg))) < 4.5)
    .map(([fg, bg]) => `${fg} on ${bg} < 4,5:1`);
}

const THEMES: readonly [string, ThemeBlocks][] = [['default', NO_THEME], ...themeBlocks(THEME)];

describe('schillen/AC-28: text in the menus reaches its contrast on any background', () => {
  test.each(THEMES.flatMap(([name, theme]) => MODES.map((mode) => [name, mode, theme] as const)))(
    'schillen/AC-28: text in the menus reaches its contrast on any background (theme %s, %s)',
    (_name, mode, theme) => {
      const tokens = tokensOf(theme, mode);
      expect([...glassProblems(tokens, INDEX), ...pairProblems(tokens)]).toStrictEqual([]);
    },
  );

  test('schillen/AC-28: text in the menus reaches its contrast on any background: a too thin surface fails', () => {
    const thin = INDEX.replace(
      /(@utility glass \{\s*background-color: color-mix\(in oklab, var\(--[\w-]+\)) [\d.]+%/,
      '$1 20%',
    );
    expect(glass(thin).opacity).toBe(0.2);
    expect(glassProblems(tokensOf(NO_THEME, 'dark'), thin)).toContain('--foreground on the surface over white < 4,5:1');
  });
});
