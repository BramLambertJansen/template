import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { buttonVariantMap } from '../../src/core/web/ui/button-recipe.ts';
import { drawn, toneColors, utilityColors } from './oklch-contrast.ts';
import { resolveTokens } from './token-resolve.ts';

// Contrast (framework §7, WCAG 2.2 AA): 4,5:1 for text, 3:1 for UI borders and the focus ring, in light and dark, across
// all variant maps of the recipes. Reads the tokens from the CSS (the only source), with the theme of the app added.
const read = (file: string) => readFileSync(path.join(import.meta.dirname, '../../src', file), 'utf8');
const css = ['core/web/styles/primitives.css', 'core/web/styles/semantic.css', 'web/styles/theme.css']
  .map(read)
  .join('\n');

type Theme = 'light' | 'dark';

function block(source: string, selector: string): string {
  const pattern = new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\']/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'g');
  return [...source.matchAll(pattern)].map((match) => match[1] ?? '').join('\n');
}

function declarations(source: string): Map<string, string> {
  return new Map([...source.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1] ?? '', (m[2] ?? '').trim()]));
}

function tokens(theme: Theme): Map<string, string> {
  const root = declarations(block(css, ':root'));
  if (theme === 'light') return root;
  return new Map([...root, ...declarations(block(css, "[data-theme='dark']"))]);
}

function resolve(values: Map<string, string>, name: string): string {
  const value = values.get(name);
  if (value === undefined) throw new Error(`token ${name} missing`);
  const reference = /^var\((--[\w-]+)\)$/.exec(value);
  return reference?.[1] === undefined ? value : resolve(values, reference[1]);
}

// OKLCH → linear sRGB (Björn Ottosson), clipped to the sRGB range.
function linearRgb(oklch: string): [number, number, number] {
  const match = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(oklch);
  if (match === null) throw new Error(`not an oklch(): ${oklch}`);
  const [l, c, h] = [Number(match[1]), Number(match[2]), (Number(match[3]) * Math.PI) / 180];
  const [a, b] = [c * Math.cos(h), c * Math.sin(h)];
  const lms = [
    l + 0.3963377774 * a + 0.2158037573 * b,
    l - 0.1055613458 * a - 0.0638541728 * b,
    l - 0.0894841775 * a - 1.291485548 * b,
  ].map((v) => v ** 3);
  const [L = 0, M = 0, S = 0] = lms;
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  return [
    clamp(4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S),
    clamp(-1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S),
    clamp(-0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S),
  ];
}

function contrast(foreground: string, background: string): number {
  const luminance = (color: string) => {
    const [r, g, b] = linearRgb(color);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [high, low] = [luminance(foreground), luminance(background)].sort((x, y) => y - x);
  return ((high ?? 0) + 0.05) / ((low ?? 0) + 0.05);
}

const ratio = (theme: Theme, fg: string, bg: string) =>
  contrast(resolve(tokens(theme), fg), resolve(tokens(theme), bg));

// Text on surface: every pair that a recipe or layout block uses.
const TEXT_PAIRS: readonly [string, string][] = [
  ['--foreground', '--background'],
  ['--muted-foreground', '--background'],
  ['--muted-foreground', '--muted'],
  ['--card-foreground', '--card'],
  ['--muted-foreground', '--card'],
  ['--popover-foreground', '--popover'],
  ['--accent-foreground', '--accent'],
  ['--destructive', '--background'],
  ['--destructive', '--card'],
  // text-link/AC-4: the link colour of TextLink.
  ['--primary', '--background'],
  ['--primary', '--card'],
  ['--sidebar-foreground', '--sidebar'],
  ['--sidebar-accent-foreground', '--sidebar-accent'],
  // A disabled button, and ghost and outline buttons, which are transparent on a card and a popover.
  ['--muted-foreground', '--secondary'],
  ['--foreground', '--card'],
  ['--foreground', '--popover'],
  ['--muted-foreground', '--popover'],
  ['--destructive', '--popover'],
  // A TextLink in a dialog and in an info notice.
  ['--primary', '--popover'],
  ['--primary', '--secondary'],
];

// Every variant of the Button variant map: text and surface. A new variant without a row here makes the test fail.
const BUTTON_PAIRS: Readonly<Record<string, readonly [string, string]>> = {
  primary: ['--primary-foreground', '--primary'],
  secondary: ['--secondary-foreground', '--secondary'],
  outline: ['--foreground', '--background'],
  ghost: ['--foreground', '--background'],
  destructive: ['--destructive-foreground', '--destructive'],
};

// Border of input fields and the focus ring: 3:1 against the background (WCAG 1.4.11).
const UI_PAIRS: readonly [string, string][] = [
  ['--input', '--background'],
  ['--input', '--card'],
  ['--ring', '--background'],
  ['--ring', '--card'],
  ['--input', '--popover'],
  ['--ring', '--popover'],
];

describe.each<Theme>(['light', 'dark'])('contrast (%s)', (theme) => {
  test.each(TEXT_PAIRS)('text %s on %s ≥ 4,5:1', (fg, bg) => {
    expect(ratio(theme, fg, bg)).toBeGreaterThanOrEqual(4.5);
  });

  test.each(Object.entries(BUTTON_PAIRS))('Button %s ≥ 4,5:1', (_, [fg, bg]) => {
    expect(ratio(theme, fg, bg)).toBeGreaterThanOrEqual(4.5);
  });

  test.each(UI_PAIRS)('UI %s on %s ≥ 3:1', (fg, bg) => {
    expect(ratio(theme, fg, bg)).toBeGreaterThanOrEqual(3);
  });
});

// Spec tabs-and-row-actions: the line under the chosen tab is a component token, so it is resolved with components.css.
const componentCss = read('core/web/styles/components.css');

describe.each<Theme>(['light', 'dark'])('the line of the tabs (%s)', (theme) => {
  test.each(['--background', '--card'])('tabs-and-row-actions/AC-52: --tabs-indicator-color on %s ≥ 3:1', (surface) => {
    const values = resolveTokens(`${componentCss}\n${css}`, theme);
    const line = values['--tabs-indicator-color'];
    expect(line).toBeDefined();
    expect(contrast(line ?? '', values[surface] ?? '')).toBeGreaterThanOrEqual(3);
  });
});

// Spec loading-and-messages: the line that shows how long a message still stays, on the message and on its track.
describe.each<Theme>(['light', 'dark'])('the line of a message (%s)', (theme) => {
  test.each(['--popover', '--secondary'])('loading-and-messages/AC-38: --toast-line-color on %s ≥ 3:1', (surface) => {
    const values = resolveTokens(`${componentCss}\n${css}`, theme);
    const line = values['--toast-line-color'];
    expect(line).toBeDefined();
    expect(contrast(line ?? '', values[surface] ?? '')).toBeGreaterThanOrEqual(3);
  });
});

describe('the contrast test itself', () => {
  test('every variant of Button has a pair in this test', () => {
    expect(Object.keys(BUTTON_PAIRS).sort()).toStrictEqual(Object.keys(buttonVariantMap.variant).sort());
  });

  test('a known wrong color fails: zinc-400 on white does not reach 4,5:1', () => {
    expect(contrast(resolve(tokens('light'), '--p-zinc-400'), resolve(tokens('light'), '--p-white'))).toBeLessThan(4.5);
  });

  test('the known values are right: black on white is 21:1', () => {
    expect(contrast('oklch(0 0 0)', 'oklch(1 0 0)')).toBeCloseTo(21, 1);
  });
});

// ui-kit-basics/AC-6: every tone of StatusBadge reaches 4,5:1, in light and dark. The tones come from the recipe text
// itself, with the colours of its utilities (soft tones, mixed in oklab), so that a new tone without enough contrast
// fails here.
const indexCss = read('core/web/styles/index.css');
const badgeTones = toneColors(read('core/web/ui/status-badge.tsx'), indexCss);

// The colour a value draws, with the theme of the app.
const paint = (theme: Theme, value: string) => drawn(resolveTokens(css, theme), value);

const toneRatio = (theme: Theme, { fg = 'missing', bg = 'missing' }: { fg?: string; bg?: string }) =>
  contrast(paint(theme, fg), paint(theme, bg));

describe.each<Theme>(['light', 'dark'])('StatusBadge (%s)', (theme) => {
  test('semantische-tokens/AC-11: all five tones are found, in order, each with a text and a surface', () => {
    expect(badgeTones.map(({ tone }) => tone)).toStrictEqual([
      'neutral',
      'accent',
      'destructive',
      'success',
      'warning',
    ]);
    expect(badgeTones.filter(({ fg, bg }) => fg === undefined || bg === undefined)).toStrictEqual([]);
  });

  test.each(badgeTones)('tone $tone ≥ 4,5:1', (tone) => {
    expect(toneRatio(theme, tone)).toBeGreaterThanOrEqual(4.5);
  });

  test.each(['--foreground', '--card-foreground', '--muted-foreground', '--primary', '--destructive'])(
    'text %s on the hover mix of a table row ≥ 4,5:1',
    (fg) => {
      const hover = utilityColors(indexCss, 'bg-row-hover')?.bg ?? 'missing';
      expect(contrast(paint(theme, `var(${fg})`), paint(theme, hover))).toBeGreaterThanOrEqual(4.5);
    },
  );

  test('a tone without a pair and a deliberately wrong mix are refused', () => {
    const sample = "tone: {\n  bare: 'px-2',\n  weak: 'soft-weak',\n}";
    const weak =
      '@utility soft-weak { background-color: color-mix(in oklab, var(--success) 60%, var(--card)); ' +
      'color: var(--success); }';
    const [bare, mixed] = toneColors(sample, weak);
    expect(bare).toStrictEqual({ tone: 'bare' });
    expect(toneRatio(theme, mixed ?? {})).toBeLessThan(4.5);
  });
});
