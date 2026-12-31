import { describe, expect, test } from 'vitest';
import {
  hardToRead,
  hexToOklch,
  oklchToHex,
  textOn,
  type Surfaces,
} from '../../src/web/features/design-system/theme-color.ts';
import { themeLines, type ChosenColor } from '../../src/web/features/design-system/theme-lines.ts';
import { readSrc, themeBlocks } from './app-themes.ts';
import { contrast, mixedColor } from './oklch-contrast.ts';
import { resolveTokens, TOKEN_FILES, type Mode } from './token-resolve.ts';

// Spec app-thema, part E: the color sums of "Adjust the look" (AC-47, AC-49) and what the lines do in a theme.css
// (AC-57), checked with the sums of the tests. The default tokens of the kit, and a theme.css text of the test itself.
const BASE = TOKEN_FILES.map(readSrc).join('\n');
const MODES: readonly Mode[] = ['light', 'dark'];
const WHITE_TEXT = 'oklch(1 0 0)';
const BLACK_TEXT = 'oklch(0 0 0)';

// --- The sums of the test ----------------------------------------------------------------------------------------------
type Rgb = [number, number, number];

// OKLCH → linear sRGB (Björn Ottosson), clipped, as in oklch-contrast.ts.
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
const channels = (oklch: string) => linearRgb(oklch).map((value) => Math.round(encode(value) * 255));
const hexChannels = (hex: string) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));

const luminance = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
function ratio(one: Rgb, two: Rgb): number {
  const [high, low] = [luminance(one), luminance(two)].sort((x, y) => y - x);
  return ((high ?? 0) + 0.05) / ((low ?? 0) + 0.05);
}

const HOVER = 90;
const ROW_HOVER = 45;

// The button at 90 % over a surface, blended in the encoded sRGB values, as the browser composites.
function hovered(color: string, surface: string): Rgb {
  const [top, under] = [linearRgb(color), linearRgb(surface)];
  const mix = (at: 0 | 1 | 2) => decode((HOVER / 100) * encode(top[at]) + (1 - HOVER / 100) * encode(under[at]));
  return [mix(0), mix(1), mix(2)];
}

const present = (values: readonly (string | undefined)[]) => values.filter((value) => value !== undefined);

// The lowest contrast of this text on the button, at rest and on hover.
function onButton(color: string, text: string, surfaces: Surfaces): number {
  const under = present([surfaces.background, surfaces.card, surfaces.popover]);
  return Math.min(contrast(text, color), ...under.map((surface) => ratio(linearRgb(text), hovered(color, surface))));
}

// The five link pairs.
function asLink(color: string, surfaces: Surfaces): number[] {
  const { background, card, popover, secondary, accent } = surfaces;
  const rowHover =
    accent === undefined || card === undefined
      ? undefined
      : mixedColor(`color-mix(in oklab, ${accent} ${String(ROW_HOVER)}%, ${card})`);
  return present([background, card, popover, secondary, rowHover]).map((surface) => contrast(color, surface));
}

const expectedHard = (color: string, text: string, surfaces: Surfaces) =>
  onButton(color, text, surfaces) < 4.5 || asLink(color, surfaces).some((value) => value < 4.5);

const expectedText = (color: string, surfaces: Surfaces) =>
  onButton(color, WHITE_TEXT, surfaces) >= onButton(color, BLACK_TEXT, surfaces) ? WHITE_TEXT : BLACK_TEXT;

// --- The colors and surfaces --------------------------------------------------------------------------------------------
const STEPS = ['00', '33', '66', '99', 'cc', 'ff'];
const GREYS = ['#595959', '#707070', '#747474', '#767676', '#777777', '#808080', '#8c8c8c'];
// Every combination of six steps per channel, and greys around the limit.
const COLORS = [...STEPS.flatMap((r) => STEPS.flatMap((g) => STEPS.map((b) => `#${r}${g}${b}`))), ...GREYS];

function surfacesOf(mode: Mode): Required<Surfaces> {
  const tokens = resolveTokens(BASE, mode);
  const read = (name: string) => tokens[name] ?? '';
  return {
    background: read('--background'),
    card: read('--card'),
    popover: read('--popover'),
    secondary: read('--secondary'),
    accent: read('--accent'),
  };
}

function oklchOf(hex: string): string {
  const color = hexToOklch(hex);
  if (color === null) throw new Error(`no oklch for ${hex}`);
  return color;
}

describe('app-thema/AC-47: the color and the text on it', () => {
  test('app-thema/AC-47: the list has at least 200 different colors', () => {
    expect(new Set(COLORS).size).toBeGreaterThanOrEqual(200);
  });

  test('app-thema/AC-47: --primary as oklch(L C H) draws the hex value, at most 1 of 255 apart per channel', () => {
    const off = COLORS.filter((hex) => {
      const drawn = channels(oklchOf(hex));
      return hexChannels(hex).some((channel, at) => Math.abs(channel - (drawn[at] ?? -10)) > 1);
    });
    expect(off).toStrictEqual([]);
  });

  test('app-thema/AC-47: oklchToHex gives the hex of an oklch(), and nothing for another form', () => {
    expect([oklchToHex('oklch(1 0 0)'), oklchToHex('oklch(0 0 0)'), oklchToHex('oklch(0.6 0 0)')]).toStrictEqual([
      '#ffffff',
      '#000000',
      '#808080',
    ]);
    expect([oklchToHex(''), oklchToHex('red'), oklchToHex('#ffffff')]).toStrictEqual([null, null, null]);
    expect([hexToOklch('red'), hexToOklch('#fff'), hexToOklch('#12345g'), hexToOklch('')]).toStrictEqual([
      null,
      null,
      null,
      null,
    ]);
  });

  test.each(MODES)('app-thema/AC-47: black or white, whichever has the higher lowest contrast (%s)', (mode) => {
    const surfaces = surfacesOf(mode);
    const wrong = COLORS.filter((hex) => textOn(oklchOf(hex), surfaces) !== expectedText(oklchOf(hex), surfaces));
    expect(wrong).toStrictEqual([]);
    expect(new Set(COLORS.map((hex) => textOn(oklchOf(hex), surfaces))).size).toBe(2);
  });

  test('app-thema/AC-47: the hover over a surface counts, and a surface that cannot be read does not', () => {
    const dark: Surfaces = { background: BLACK_TEXT };
    const decided = COLORS.filter((hex) => expectedText(oklchOf(hex), dark) !== expectedText(oklchOf(hex), {}));
    expect(decided.length).toBeGreaterThan(0);
    for (const hex of decided) {
      expect(textOn(oklchOf(hex), dark), hex).toBe(expectedText(oklchOf(hex), dark));
      for (const unread of [{}, { background: '' }, { background: 'black' }]) {
        expect(textOn(oklchOf(hex), unread), hex).toBe(expectedText(oklchOf(hex), {}));
      }
    }
  });
});

const source = (file: string) => readSrc(file).replace(/\s+/g, ' ');

describe('app-thema/AC-49: the warning', () => {
  test.each(MODES)('app-thema/AC-49: shows exactly when a pair is below 4.5 (%s)', (mode) => {
    const surfaces = surfacesOf(mode);
    const cases = COLORS.flatMap((hex) => [WHITE_TEXT, BLACK_TEXT].map((text) => ({ hex, text, color: oklchOf(hex) })));
    const wrong = cases.filter(
      ({ color, text }) => hardToRead(color, text, surfaces) !== expectedHard(color, text, surfaces),
    );
    expect(wrong.map(({ hex, text }) => `${hex} with ${text}`)).toStrictEqual([]);
    expect(new Set(cases.map(({ color, text }) => expectedHard(color, text, surfaces))).size).toBe(2);
  });

  const WHITE_ALL: Required<Surfaces> = {
    background: WHITE_TEXT,
    card: WHITE_TEXT,
    popover: WHITE_TEXT,
    secondary: WHITE_TEXT,
    accent: WHITE_TEXT,
  };

  // Each link pair alone: black with white text is fine on white, and one surface makes it too weak.
  test.each([
    ['background', 'oklch(0.3 0 0)'],
    ['card', 'oklch(0.3 0 0)'],
    ['popover', 'oklch(0.3 0 0)'],
    ['secondary', 'oklch(0.3 0 0)'],
    // Only through the hover of a table row: 45 % of black into the white card.
    ['accent', BLACK_TEXT],
  ] as const)('app-thema/AC-49: the link pair with %s alone gives the warning', (name, value) => {
    const surfaces = { ...WHITE_ALL, [name]: value };
    const verdicts = (judge: typeof hardToRead) =>
      [WHITE_ALL, surfaces].map((given) => judge(BLACK_TEXT, WHITE_TEXT, given));
    expect(verdicts(expectedHard)).toStrictEqual([false, true]);
    expect(verdicts(hardToRead)).toStrictEqual([false, true]);
  });

  // Dark accents in small steps: the verdict turns at 45 %, and at another lightness with one percent more or less.
  test('app-thema/AC-49: the hover of a table row counts with its own share', () => {
    const accents = Array.from({ length: 21 }, (_, step) => `oklch(${String(step / 100)} 0 0)`);
    const verdicts = (judge: typeof hardToRead) =>
      accents.map((accent) => judge(BLACK_TEXT, WHITE_TEXT, { ...WHITE_ALL, accent }));
    expect(new Set(verdicts(expectedHard)).size).toBe(2);
    expect(verdicts(hardToRead)).toStrictEqual(verdicts(expectedHard));
  });

  test('app-thema/AC-49: the text at rest gives the warning', () => {
    // White on white, without any surface.
    expect(hardToRead(WHITE_TEXT, WHITE_TEXT, {})).toBe(true);
    expect(hardToRead(BLACK_TEXT, WHITE_TEXT, {})).toBe(false);
  });

  test.each(['background', 'card', 'popover'])(
    'app-thema/AC-49: the text on hover over %s alone gives the warning',
    (name) => {
      // A grey that passes at rest and as a link, and not at 90 % over white.
      const grey = oklchOf('#747474');
      const under: Surfaces = { [name]: WHITE_TEXT };
      expect([contrast(WHITE_TEXT, grey) >= 4.5, expectedHard(grey, WHITE_TEXT, under)]).toStrictEqual([true, true]);
      expect([under, {}].map((given) => hardToRead(grey, WHITE_TEXT, given))).toStrictEqual([true, false]);
    },
  );

  test('app-thema/AC-49: both hovers have the shares of button-recipe.ts and index.css', () => {
    expect(source('core/web/ui/button-recipe.ts')).toContain(`hover:bg-primary/${String(HOVER)} `);
    expect(source('core/web/styles/index.css')).toContain(
      `@utility bg-row-hover { background-color: color-mix(in oklab, var(--accent) ${String(ROW_HOVER)}%, var(--card)); }`,
    );
  });
});

// --- app-thema/AC-57: the lines in a theme.css --------------------------------------------------------------------------
const APP_BLOCKS = `:root { --primary: var(--p-ink-600); --radius: 1rem; }
:root, [data-app-theme] { --button-radius: 0.25rem; }`;
const THEME_BLOCKS = `[data-app-theme='probe'] { --radius: 0rem; --primary: var(--p-ink-750); }
[data-app-theme='probe'][data-theme='dark'],
[data-theme='dark'] [data-app-theme='probe'] { --primary: var(--p-ink-300); }`;

// "below the blocks of the app itself and above the themes", and "below the blocks of this theme".
const withoutTheme = (lines: string) => [APP_BLOCKS, lines, THEME_BLOCKS].join('\n');
const inTheme = (lines: string) => [APP_BLOCKS, THEME_BLOCKS, lines].join('\n');

const chosen = (hex: string, text: ChosenColor['text']): ChosenColor => ({ hex, text });
const LIGHT = chosen('#336699', 'oklch(1 0 0)');
const DARK = chosen('#ffcc66', 'oklch(0 0 0)');
const near = (value: string | undefined, hex: string) =>
  channels(value ?? '').every((channel, at) => Math.abs(channel - (hexChannels(hex)[at] ?? -10)) <= 1);

describe('app-thema/AC-57: the chosen values as the contrast tests read them', () => {
  test('app-thema/AC-57: without a theme, light and dark', () => {
    const lines = themeLines({ light: LIGHT, dark: DARK, rounding: '0.5rem', space: '0.3rem' }, null);
    const [light, dark] = MODES.map((mode) => resolveTokens(`${BASE}\n${withoutTheme(lines)}`, mode));
    for (const [tokens, color] of [
      [light, LIGHT],
      [dark, DARK],
    ] as const) {
      expect(near(tokens?.['--primary'], color.hex)).toBe(true);
      expect(tokens?.['--primary-foreground']).toBe(color.text);
      expect([tokens?.['--radius'], tokens?.['--density-space']]).toStrictEqual(['0.5rem', '0.3rem']);
      expect(tokens?.['--button-background-image']).toBe('none');
    }
  });

  test('app-thema/AC-57: without a theme, a light color alone also counts in dark mode', () => {
    const lines = themeLines({ light: LIGHT }, null);
    const tokens = resolveTokens(`${BASE}\n${withoutTheme(lines)}`, 'dark');
    expect(near(tokens['--primary'], LIGHT.hex)).toBe(true);
  });

  test('app-thema/AC-57: in a theme, light and dark', () => {
    const lines = themeLines({ light: LIGHT, dark: DARK, rounding: '2rem', space: '0.2rem' }, 'probe');
    const blocks = themeBlocks(inTheme(lines)).get('probe');
    expect(near(blocks?.light.get('--primary'), LIGHT.hex)).toBe(true);
    expect(near(blocks?.dark.get('--primary'), DARK.hex)).toBe(true);
    expect(
      ['--primary-foreground', '--radius', '--density-space', '--button-background-image'].map((name) =>
        blocks?.light.get(name),
      ),
    ).toStrictEqual([LIGHT.text, '2rem', '0.2rem', 'none']);
    expect(blocks?.dark.get('--primary-foreground')).toBe(DARK.text);
  });

  test('app-thema/AC-57: in a theme with a dark block of its own, a light color alone leaves that block', () => {
    const lines = themeLines({ light: LIGHT }, 'probe');
    const blocks = themeBlocks(inTheme(lines)).get('probe');
    expect(near(blocks?.light.get('--primary'), LIGHT.hex)).toBe(true);
    expect(blocks?.dark.get('--primary')).toBe('var(--p-ink-300)');
  });
});
