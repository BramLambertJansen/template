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

function tokensOf(theme: ThemeBlocks, mode: Mode, themeCss = THEME): Tokens {
  const parts = [BASE, themeCss, block(':root', theme.light)];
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
// The first rule of the utility is what a browser with blur draws; the fallbacks below it are opaque. Its opacity is the
// token --shell-glass-opacity (spec app-thema, part E), so it is read from the tokens of each theme.
function glassSurface(css: string): string {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const found =
    /@utility glass \{\s*background-color: color-mix\(in oklab, var\((--[\w-]+)\) var\(--shell-glass-opacity\), transparent\);/.exec(
      plain,
    );
  if (found === null) throw new Error('no glass utility that mixes a colour into transparent by --shell-glass-opacity');
  return found[1] ?? '';
}

// A percentage from 0% to 100%, as a share; undefined for any other form (the browser would draw no surface).
function glassOpacity(tokens: Tokens): number | undefined {
  const found = /^(\d+(?:\.\d+)?)%$/.exec(tokens['--shell-glass-opacity'] ?? '');
  const percent = Number(found?.[1]);
  return found === null || percent > 100 ? undefined : percent / 100;
}

// Text that stands on the surface: the items, "More" and the actions, and the profile button.
const ON_GLASS = ['--sidebar-foreground', '--foreground'] as const;

function glassProblems(tokens: Tokens, css: string): string[] {
  const surface = glassSurface(css);
  const opacity = glassOpacity(tokens);
  if (opacity === undefined)
    return [`--shell-glass-opacity: ${String(tokens['--shell-glass-opacity'])} is not a percentage from 0% to 100%`];
  const color = linearRgb(tokens[surface] ?? '');
  return ON_GLASS.flatMap((name) =>
    ([0, 1] as const)
      .filter((behind) => ratio(linearRgb(tokens[name] ?? ''), over(color, opacity, behind)) < 4.5)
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
    const thin = `${THEME}\n:root { --shell-glass-opacity: 20%; }`;
    const tokens = tokensOf(NO_THEME, 'dark', thin);
    expect(glassOpacity(tokens)).toBe(0.2);
    expect(glassProblems(tokens, INDEX)).toContain('--foreground on the surface over white < 4,5:1');
  });
});

// --- Spec app-thema, part E: an app sets the opacity ----------------------------------------------------------------------
// The theme.css text of the test itself: no theme of the app.
function problemsPerTheme(themeCss: string): string[] {
  const themes: readonly [string, ThemeBlocks][] = [['default', NO_THEME], ...themeBlocks(themeCss)];
  return themes.flatMap(([name, theme]) =>
    MODES.flatMap((mode) =>
      glassProblems(tokensOf(theme, mode, themeCss), INDEX).map((problem) => `theme ${name}, ${mode}: ${problem}`),
    ),
  );
}

const inTheme = (opacity: string) => `[data-app-theme='probe'] { --shell-glass-opacity: ${opacity}; }`;
const onRoot = (opacity: string) => `:root { --shell-glass-opacity: ${opacity}; }`;
const where = (problems: readonly string[]) => [...new Set(problems.map((problem) => problem.split(':')[0]))];

describe('app-thema/AC-37: an opacity that leaves text in the top menu unreadable', () => {
  test('app-thema/AC-37: on :root the test fails and names theme and mode', () => {
    const problems = problemsPerTheme(onRoot('20%'));
    expect(where(problems)).toStrictEqual(['theme default, light', 'theme default, dark']);
    expect(problems).toContain('theme default, dark: --foreground on the surface over white < 4,5:1');
    expect(problemsPerTheme(onRoot('100%'))).toStrictEqual([]);
  });

  test('app-thema/AC-37: in a theme the test fails and names that theme and mode only', () => {
    expect(where(problemsPerTheme(inTheme('20%')))).toStrictEqual(['theme probe, light', 'theme probe, dark']);
    expect(problemsPerTheme(inTheme('100%'))).toStrictEqual([]);
  });
});

describe('app-thema/AC-38: an opacity of another form than a percentage from 0% to 100%', () => {
  test.each(['0.5', '120%', '-5%'])('app-thema/AC-38: %s fails and names the value', (value) => {
    const message = `--shell-glass-opacity: ${value} is not a percentage from 0% to 100%`;
    expect(problemsPerTheme(onRoot(value))).toContain(`theme default, light: ${message}`);
    expect(problemsPerTheme(inTheme(value))).toContain(`theme probe, dark: ${message}`);
  });

  test.each(['0%', '74.5%', '100%'])('app-thema/AC-38: %s has the right form', (value) => {
    expect(problemsPerTheme(onRoot(value)).filter((problem) => problem.includes('percentage'))).toStrictEqual([]);
  });
});
