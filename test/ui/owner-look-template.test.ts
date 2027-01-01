import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { compile } from 'tailwindcss';
import { describe, expect, test } from 'vitest';
import { drawn } from './oklch-contrast.ts';
import { resolveTokens, TOKEN_FILES, type Mode } from './token-resolve.ts';

// The owner's look (design track, piece 7). Template only: an app has its own look.
const root = path.join(import.meta.dirname, '../..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');
const UI = 'src/core/web/ui';
const BASE = TOKEN_FILES.map((file) => read(`src/${file}`)).join('\n');

async function compiled(candidates: string[]): Promise<string> {
  const index = 'src/core/web/styles/index.css';
  const compiler = await compile(read(index), {
    base: path.join(root, path.dirname(index)),
    from: path.join(root, index),
    loadStylesheet: async (id, base) => {
      const file = id === 'tailwindcss' ? path.join(root, 'node_modules/tailwindcss/index.css') : path.join(base, id);
      return Promise.resolve({ path: file, base: path.dirname(file), content: readFileSync(file, 'utf8') });
    },
  });
  return compiler.build(candidates);
}

const RADII = ['button', 'control', 'card', 'badge', 'tabs', 'notice', 'dialog', 'toast', 'skeleton'] as const;

// A radius that is 0 when --radius is 0: --radius itself, or a multiple of it.
const FOLLOWS = /^(0rem|calc\(0rem \* [\d.]+\))$/;

describe('--radius: 0rem alone squares the app', () => {
  test.each<Mode>(['light', 'dark'])(
    '--radius: 0rem alone squares button, badge, tabs, field, card, notice, dialog and toast (%s)',
    (mode) => {
      const tokens = resolveTokens(`${BASE}\n:root { --radius: 0rem; }`, mode);
      const round = RADII.map((name) => [name, tokens[`--${name}-radius`] ?? '(missing)'] as const).filter(
        ([, value]) => !FOLLOWS.test(value),
      );
      expect(round).toStrictEqual([]);
    },
  );

  test('no recipe of those components fixes a round corner of its own', () => {
    const files = readdirSync(path.join(root, UI)).filter((file) => /\.tsx?$/.test(file) && !file.includes('.test.'));
    // Avatars and the step numbers of the wizard are round on purpose; so is the avatar of a list skeleton, in index.css.
    const round = files.filter((file) => read(`${UI}/${file}`).includes('rounded-full'));
    expect(round.sort()).toStrictEqual(['avatar.tsx', 'topbar.tsx', 'wizard.tsx']);
  });
});

test('the hover tint of a table row only applies with a pointer that can hover', async () => {
  const tint = read(`${UI}/table.tsx`).match(/[^\s'"]*:bg-row-hover/)?.[0] ?? 'missing';
  expect(await compiled([tint])).toMatch(/@media \(hover: hover\) \{\s*\S*bg-row-hover tr:hover \{/);
});

// Spec loading-and-messages: the gray bars stand out, also at their faintest. The browser mixes opacity in sRGB.
const SURFACES = ['--background', '--card'];

// The sRGB channels (0 to 1, gamma encoded) of an oklch() colour, and the WCAG contrast of two such colours.
function srgb(oklch: string): number[] {
  const match = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(oklch);
  if (match === null) throw new Error(`not an oklch(): ${oklch}`);
  const [, l = 0, c = 0, h = 0] = match.map(Number);
  const [a, b] = [c * Math.cos((h * Math.PI) / 180), c * Math.sin((h * Math.PI) / 180)];
  const [x = 0, y = 0, z = 0] = [
    l + 0.3963377774 * a + 0.2158037573 * b,
    l - 0.1055613458 * a - 0.0638541728 * b,
    l - 0.0894841775 * a - 1.291485548 * b,
  ].map((v) => v ** 3);
  return [
    4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z,
    -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z,
    -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z,
  ]
    .map((v) => Math.min(1, Math.max(0, v)))
    .map((v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
}

function srgbContrast(first: number[], second: number[]): number {
  const luminance = (color: number[]) => {
    const [r = 0, g = 0, b = 0] = color.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [high = 0, low = 0] = [luminance(first), luminance(second)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

// The lowest opacity that the keyframes of the breathing in index.css name.
function faintest(): number {
  const css = read('src/core/web/styles/index.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const blocks = [...css.matchAll(/@keyframes [\w-]*breathe[\w-]* \{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)];
  expect(blocks, 'one @keyframes with "breathe" in its name').toHaveLength(1);
  const named = [...(blocks[0]?.[1] ?? '').matchAll(/opacity:\s*([\d.]+)/g)].map((match) => Number(match[1]));
  expect(named.length).toBeGreaterThan(0);
  return Math.min(...named);
}

describe.each<Mode>(['light', 'dark'])('the bars of a skeleton (%s)', (mode) => {
  const colour = (name: string) => {
    const tokens = resolveTokens(BASE, mode);
    expect(tokens[name], name).toBeDefined();
    return drawn(tokens, `var(${name})`);
  };

  test.each(SURFACES)('loading-and-messages/AC-13: --skeleton-color has at least 1.25:1 with %s', (surface) => {
    expect(srgbContrast(srgb(colour('--skeleton-color')), srgb(colour(surface)))).toBeGreaterThanOrEqual(1.25);
  });

  test.each(SURFACES)('loading-and-messages/AC-14: a bar at its faintest has at least 1.2:1 with %s', (surface) => {
    const bar = srgb(colour('--skeleton-color'));
    const under = srgb(colour(surface));
    const opacity = faintest();
    const mixed = bar.map((channel, index) => channel * opacity + (under[index] ?? 0) * (1 - opacity));
    expect(opacity).toBeLessThan(1);
    expect(srgbContrast(mixed, under)).toBeGreaterThanOrEqual(1.2);
  });
});

describe('boxes that hold content share the surface of the card', () => {
  const BOXES = [
    'list.tsx',
    'accordion.tsx',
    'table.tsx',
    'stat-tile.tsx',
    'section.tsx',
    'empty-state.tsx',
    'editable-section.tsx',
    'bulk-actions.tsx',
  ];
  const SHARED = ['surface', 'rounded-card', 'border-card-width', 'bg-card'];

  test.each([...BOXES, 'card.tsx'])(
    'boxes that hold content share the radius, border and shadow of the card: %s',
    (file) => {
      const words = read(`${UI}/${file}`).split(/[\s'"`,()]+/);
      expect(SHARED.filter((name) => !words.includes(name))).toStrictEqual([]);
    },
  );

  test('the shared utility takes its shadow from the card and drops it, with a 1px border, inside a surface', async () => {
    const output = await compiled(['surface']);
    expect(output).toContain('box-shadow: var(--card-shadow)');
    expect(output).toMatch(/:is\(\.surface, dialog\) [^{]*\{\s*border-width: 1px;/);
    expect(output).toMatch(/:is\(\.surface, dialog\) [^{]*:not\(:focus-visible\)[^{]*\{\s*box-shadow: none;/);
  });
});
