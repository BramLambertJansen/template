import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { themeBlocks } from './app-themes.ts';
import { contrast } from './oklch-contrast.ts';
import { resolveTokens, TOKEN_FILES, type Mode } from './token-resolve.ts';

// Spec app-thema/AC-5: every colour pair of a component (`--<component>-bg` with `--<component>-fg`) reaches 4,5:1 and the
// focus ring is at least 2 px, in light and dark, with the theme of the app (theme.css) added. A theme that breaks a pair or
// the ring makes this test fail with the pair or the token in the message.
const read = (file: string) => readFileSync(path.join(import.meta.dirname, '../../src', file), 'utf8');
const BASE = TOKEN_FILES.map(read).join('\n');
const THEME = read('web/styles/theme.css');

const MIN_TEXT = 4.5;
const MIN_RING_PX = 2;
const REM_PX = 16;

// The colour pairs from components.css: every --<x>-bg with a --<x>-fg.
const PAIRS = Object.keys(resolveTokens(BASE, 'light'))
  .filter((name) => name.endsWith('-bg'))
  .map((bg) => [bg.replace(/-bg$/, '-fg'), bg] as const);

// px or rem to px; `max(a, b)` with both measurable to the largest. What cannot be measured counts as 0 (so it fails).
function toPx(value: string): number {
  const max = /^max\((.+)\)$/.exec(value);
  if (max?.[1] !== undefined) return Math.max(...max[1].split(',').map((part) => toPx(part.trim())));
  const match = /^([\d.]+)(px|rem)$/.exec(value);
  if (match === null) return 0;
  return Number(match[1]) * (match[2] === 'rem' ? REM_PX : 1);
}

// Spec app-thema, part D (AC-27): --button-background-image is `none` or a linear-gradient whose colour stops are each a
// token, a hex or oklch() colour, or a color-mix(in oklab, …) of two of those; every stop reaches 4,5:1 against
// --primary-foreground, and so does every step between two stops. color-mix() mixes in Oklab; a gradient blends in sRGB
// when every stop is a hex colour, otherwise in Oklab, as the browser does.
type Lab = readonly [number, number, number];
type Rgb = readonly [number, number, number]; // bytes

const toLinear = (channel: number) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);

function hexRgb(value: string): Rgb | undefined {
  const hex = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(value)?.[1];
  if (hex === undefined) return undefined;
  const full = hex.length === 3 ? hex.replace(/./g, '$&$&') : hex;
  const [r = 0, g = 0, b = 0] = [0, 2, 4].map((at) => parseInt(full.slice(at, at + 2), 16));
  return [r, g, b];
}

function rgbLab(rgb: Rgb): Lab {
  const [r = 0, g = 0, b = 0] = rgb.map((byte) => toLinear(byte / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

// Splits on a separator that is not inside brackets.
function split(value: string, separator: RegExp): string[] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;
  for (const [char] of value.matchAll(/./gs)) {
    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;
    if (depth === 0 && separator.test(char)) {
      parts.push(current);
      current = '';
    } else current += char;
  }
  return [...parts, current].map((part) => part.trim()).filter((part) => part !== '');
}

function plainColor(value: string): Lab | undefined {
  const rgb = hexRgb(value);
  if (rgb !== undefined) return rgbLab(rgb);
  const oklch = /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)\s*\)$/.exec(value);
  if (oklch === null) return undefined;
  const [l, chroma, hue] = [Number(oklch[1]), Number(oklch[3]), (Number(oklch[4]) * Math.PI) / 180];
  return [oklch[2] === '%' ? l / 100 : l, chroma * Math.cos(hue), chroma * Math.sin(hue)];
}

// The two percentages of a color-mix as CSS completes them; below 100 % in total the result is see-through: refused.
function weights(first: number | undefined, second: number | undefined): [number, number] | undefined {
  const a = first ?? (second === undefined ? 50 : 100 - second);
  const b = second ?? 100 - a;
  return a >= 0 && b >= 0 && a + b >= 100 ? [a / (a + b), b / (a + b)] : undefined;
}

function color(value: string): Lab | undefined {
  const mix = /^color-mix\((.*)\)$/.exec(value)?.[1];
  if (mix === undefined) return plainColor(value);
  const [space, ...sides] = split(mix, /,/);
  if (space !== 'in oklab' || sides.length !== 2) return undefined;
  const parsed = sides.map((side) => {
    const match = /^(.*?)(?:\s+([\d.]+)%)?$/.exec(side);
    return { lab: plainColor(match?.[1] ?? ''), share: match?.[2] === undefined ? undefined : Number(match[2]) };
  });
  const [x, y] = parsed;
  const share = weights(x?.share, y?.share);
  if (x?.lab === undefined || y?.lab === undefined || share === undefined) return undefined;
  const [p, q] = share;
  return [x.lab[0] * p + y.lab[0] * q, x.lab[1] * p + y.lab[1] * q, x.lab[2] * p + y.lab[2] * q];
}

function oklchText([l, a, b]: Lab): string {
  const hue = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  return `oklch(${l.toFixed(6)} ${Math.hypot(a, b).toFixed(6)} ${hue.toFixed(6)})`;
}

const DIRECTION = /^(to (top|bottom|left|right)( (top|bottom|left|right))?|-?[\d.]+(deg|turn|rad))$/;

interface Stop {
  readonly lab: Lab;
  readonly rgb: Rgb | undefined; // only of a hex colour
}

// The colour of every stop, or undefined when the value has another form than the allowed linear-gradient.
function gradientStops(value: string): Stop[] | undefined {
  const inside = /^linear-gradient\((.*)\)$/.exec(value)?.[1];
  if (inside === undefined || split(value, /,/).length !== 1) return undefined;
  const parts = split(inside, /,/);
  const stops = (DIRECTION.test(parts[0] ?? '') ? parts.slice(1) : parts).map((part) => {
    const written = part.replace(/(\s+(-?[\d.]+(%|px|rem|em)|0)){1,2}$/, '');
    const lab = color(written);
    return lab === undefined ? undefined : { lab, rgb: hexRgb(written) };
  });
  if (stops.length < 2 || stops.some((stop) => stop === undefined)) return undefined;
  return stops.filter((stop) => stop !== undefined);
}

const STEPS = 16;
const blend = (from: Lab, to: Lab, share: number): Lab => [
  from[0] + (to[0] - from[0]) * share,
  from[1] + (to[1] - from[1]) * share,
  from[2] + (to[2] - from[2]) * share,
];

// The colours on the way from each stop to the next, in sRGB when every stop is a hex colour, otherwise in Oklab.
function inBetween(stops: readonly Stop[]): Lab[] {
  const hex = stops.every((stop) => stop.rgb !== undefined);
  return stops.slice(1).flatMap((to, index) => {
    const from = stops[index] ?? to;
    return Array.from({ length: STEPS - 1 }, (_, step) => {
      const share = (step + 1) / STEPS;
      return hex && from.rgb && to.rgb ? rgbLab(blend(from.rgb, to.rgb, share)) : blend(from.lab, to.lab, share);
    });
  });
}

const IMAGE = '--button-background-image';
// A middle-dark --primary cannot carry the default highlight: every contrast message names the way out.
const WAY_OUT = `(set ${IMAGE}: none for a --primary that cannot carry an image)`;

function imageProblems(tokens: Record<string, string>): string[] {
  const value = tokens[IMAGE];
  if (value === undefined || value === 'none') return [];
  const stops = gradientStops(value);
  if (stops === undefined) return [`${IMAGE} has a form that cannot be checked: ${value}`];
  const foreground = tokens['--primary-foreground'] ?? '';
  const weak = (lab: Lab) => contrast(foreground, oklchText(lab)) < MIN_TEXT;
  if (stops.some((stop) => weak(stop.lab)))
    return [`${IMAGE} has a stop below 4,5:1 on --primary-foreground: ${value} ${WAY_OUT}`];
  return inBetween(stops).some(weak)
    ? [`${IMAGE} drops below 4,5:1 between two stops on --primary-foreground: ${value} ${WAY_OUT}`]
    : [];
}

// Every theme of theme.css on top of the base, computed as a theme on the document (as contrast-themes.test.ts does).
function themeImageProblems(themeCss: string, mode: Mode): string[] {
  const block = (selector: string, tokens: ReadonlyMap<string, string>) =>
    `${selector} { ${[...tokens].map(([name, value]) => `${name}: ${value};`).join(' ')} }`;
  return [...themeBlocks(themeCss)].flatMap(([name, theme]) => {
    const parts = [BASE, themeCss, block(':root', theme.light)];
    if (mode === 'dark') parts.push(block("[data-theme='dark']", theme.dark));
    return imageProblems(resolveTokens(parts.join('\n'), mode)).map((problem) => `theme ${name}: ${problem}`);
  });
}

function problems(theme: string, mode: Mode): string[] {
  const tokens = resolveTokens(`${BASE}\n${theme}`, mode);
  const pairs = PAIRS.filter(([fg, bg]) => contrast(tokens[fg] ?? '', tokens[bg] ?? '') < MIN_TEXT).map(
    ([fg, bg]) => `${mode}: ${fg} on ${bg} < 4,5:1`,
  );
  const image = imageProblems(tokens).map((problem) => `${mode}: ${problem}`);
  const ring = toPx(tokens['--focus-ring-width'] ?? '');
  const found = [...pairs, ...image];
  return ring < MIN_RING_PX ? [...found, `${mode}: --focus-ring-width ${String(ring)}px < 2px`] : found;
}

describe.each<Mode>(['light', 'dark'])('component tokens (%s)', (mode) => {
  test('app-thema/AC-5: the pairs control and table-header are in the test', () => {
    expect(PAIRS).toEqual(
      expect.arrayContaining([
        ['--control-fg', '--control-bg'],
        ['--table-header-fg', '--table-header-bg'],
      ]),
    );
  });

  test('app-thema/AC-5: every component color pair reaches 4,5:1 and the focus ring is at least 2 px, with theme.css', () => {
    expect(problems(THEME, mode)).toStrictEqual([]);
  });

  test('app-thema/AC-5: a theme.css that puts a pair below the threshold fails and names the pair', () => {
    const weak = ':root, [data-app-theme] { --control-fg: var(--p-zinc-300); --control-bg: var(--p-white); }';
    expect(problems(weak, mode)).toStrictEqual([`${mode}: --control-fg on --control-bg < 4,5:1`]);
  });

  test('app-thema/AC-5: --focus-ring-width directly below 2 px fails; through --density-focus-ring the max() stops it', () => {
    expect(problems(':root { --focus-ring-width: 1px; }', mode)).toStrictEqual([
      `${mode}: --focus-ring-width 1px < 2px`,
    ]);
    expect(problems(':root { --density-focus-ring: 1px; }', mode)).toStrictEqual([]);
  });
});

describe.each<Mode>(['light', 'dark'])('app-thema/AC-27: the image on the primary button (%s)', (mode) => {
  const set = (value: string) => `:root, [data-app-theme] { --button-background-image: ${value}; }`;
  const weak = (value: string) =>
    `--button-background-image has a stop below 4,5:1 on --primary-foreground: ${value} ${WAY_OUT}`;
  // Two colours that reach 4,5:1 against --primary-foreground in this mode, and one that does not.
  const [one, two, bad] =
    mode === 'light' ? ['#000000', 'oklch(0.3 0.1 260)', '#eeeeee'] : ['#ffffff', 'oklch(0.95 0.02 260)', '#111111'];

  test('app-thema/AC-27: the default --button-background-image is a gradient that passes', () => {
    expect(resolveTokens(BASE, mode)['--button-background-image']).toMatch(/^linear-gradient\(/);
    expect(imageProblems(resolveTokens(BASE, mode))).toStrictEqual([]);
  });

  test('app-thema/AC-27: every theme of theme.css passes', () => {
    expect(themeImageProblems(THEME, mode)).toStrictEqual([]);
  });

  test.each([
    ['none', 'none'],
    ['two tokens', 'linear-gradient(var(--primary), var(--primary))'],
    ['hex and oklch with a direction and positions', `linear-gradient(to bottom, ${one} 0%, ${two} 100%)`],
    ['a color-mix', `linear-gradient(180deg, color-mix(in oklab, ${one} 40%, ${two}), ${one})`],
  ])('app-thema/AC-27: allowed: %s', (_name, value) => {
    expect(imageProblems(resolveTokens(`${BASE}\n${set(value)}`, mode))).toStrictEqual([]);
  });

  test.each([
    ['the last stop', `linear-gradient(${one}, ${bad})`],
    ['a middle stop', `linear-gradient(${one}, ${bad}, ${two})`],
    ['a color-mix', `linear-gradient(color-mix(in oklab, ${bad} 90%, ${one}), ${two})`],
  ])('app-thema/AC-27: a stop below 4,5:1 fails and names the value: %s', (_name, value) => {
    expect(problems(set(value), mode)).toStrictEqual([`${mode}: ${weak(value)}`]);
  });

  test.each([
    ['a picture', "url('/x.png')"],
    ['a radial gradient', 'radial-gradient(#000000, #000000)'],
    ['two images', 'linear-gradient(#000000, #000000), linear-gradient(#000000, #000000)'],
    ['a named colour', 'linear-gradient(black, black)'],
    ['a see-through stop', 'linear-gradient(oklch(0 0 0 / 0.1), #000000)'],
    ['transparent', 'linear-gradient(transparent, #000000)'],
    ['another space to mix in', 'linear-gradient(color-mix(in srgb, #000000, #000000), #000000)'],
    ['a mix below 100 %', 'linear-gradient(color-mix(in oklab, #000000 10%, #000000 10%), #000000)'],
    ['a mix inside a mix', 'linear-gradient(color-mix(in oklab, color-mix(in oklab, #000, #000), #000), #000)'],
  ])('app-thema/AC-27: another form fails and names the value: %s', (_name, value) => {
    expect(problems(set(value), mode)).toStrictEqual([
      `${mode}: --button-background-image has a form that cannot be checked: ${value}`,
    ]);
  });

  const between = (value: string) =>
    `--button-background-image drops below 4,5:1 between two stops on --primary-foreground: ${value} ${WAY_OUT}`;
  // The image problems with a text colour of the test's own.
  const onText = (text: string, value: string) =>
    imageProblems(resolveTokens(`${BASE}\n${set(value)} :root { --primary-foreground: ${text}; }`, mode));
  const [white, nearBlack] = ['oklch(1 0 0)', 'oklch(0.1 0 0)'];

  test('app-thema/AC-27: two good hex stops with a weak middle fail, as the browser blends them in sRGB', () => {
    expect(onText(nearBlack, 'linear-gradient(#ff0000, #ff0000)')).toStrictEqual([]);
    expect(onText(nearBlack, 'linear-gradient(#008c00, #008c00)')).toStrictEqual([]);
    const gradient = 'linear-gradient(#ff0000, #008c00)';
    expect(onText(nearBlack, gradient)).toStrictEqual([between(gradient)]);
  });

  test('app-thema/AC-27: with a stop that is not a hex colour the same two are blended in oklab', () => {
    const gradient = 'linear-gradient(color-mix(in oklab, #ff0000, #ff0000), #008c00)';
    expect(onText(nearBlack, gradient)).toStrictEqual([]);
  });

  test('app-thema/AC-27: every pair of stops counts, and one stop that is not a hex colour makes all blend in oklab', () => {
    const second = 'linear-gradient(#ff0000, #ff0000, #008c00)';
    expect(onText(nearBlack, second)).toStrictEqual([between(second)]);
    const mixed = 'linear-gradient(color-mix(in oklab, #ff0000, #ff0000), #ff0000, #008c00)';
    expect(onText(nearBlack, mixed)).toStrictEqual([]);
  });

  test('app-thema/AC-27: a saturated hex stop just above 4,5:1 passes, just below fails', () => {
    expect(onText(white, 'linear-gradient(#ee0000, #ee0000)')).toStrictEqual([]);
    const gradient = 'linear-gradient(#ef0000, #ef0000)';
    expect(onText(white, gradient)).toStrictEqual([weak(gradient)]);
  });

  test('app-thema/AC-27: a three-digit hex colour is read as its six digits', () => {
    expect(onText(white, 'linear-gradient(#e00, #e00)')).toStrictEqual([]);
  });

  test('app-thema/AC-27: a weak stop only in the dark block of a theme fails in dark and passes in light', () => {
    const value = 'linear-gradient(#111111, #111111)';
    const theme = [
      "[data-app-theme='x'] { --radius: 0px; }",
      "[data-app-theme='x'][data-theme='dark'],\n[data-theme='dark'] [data-app-theme='x'] {",
      `  --button-background-image: ${value};\n}`,
    ].join('\n');
    expect(themeImageProblems(theme, mode)).toStrictEqual(mode === 'dark' ? [`theme x: ${weak(value)}`] : []);
  });

  test('app-thema/AC-27: a gradient that passes the colour of the text fails, although each stop reaches 4,5:1', () => {
    // A mid grey as text colour: black and white both reach 4,5:1 against it.
    const onGrey = (value: string) =>
      problems(`${set(value)} :root { --primary-foreground: oklch(0.5636 0 0); }`, mode);
    const gradient = 'linear-gradient(#000000, #ffffff)';
    expect(onGrey('linear-gradient(#000000, #000000)')).toStrictEqual([]);
    expect(onGrey('linear-gradient(#ffffff, #ffffff)')).toStrictEqual([]);
    expect(onGrey(gradient)).toStrictEqual([`${mode}: ${between(gradient)}`]);
  });

  test('app-thema/AC-27: blue-700 as only --primary fails with the default image and passes without it', () => {
    const only = ':root { --primary: var(--p-blue-700); --primary-foreground: var(--p-white); }';
    const image = resolveTokens(`${BASE}\n${only}`, mode)['--button-background-image'] ?? '';
    expect(problems(only, mode)).toStrictEqual([`${mode}: ${weak(image)}`]);
    expect(weak(image)).toContain('--button-background-image: none');
    expect(problems(`${only} :root, [data-app-theme] { --button-background-image: none; }`, mode)).toStrictEqual([]);
  });

  test('app-thema/AC-27: a stop with a position and too little contrast still fails', () => {
    const value = `linear-gradient(color-mix(in oklab, ${bad} 82%, ${one}), ${one} 85%)`;
    expect(problems(set(value), mode)).toStrictEqual([`${mode}: ${weak(value)}`]);
  });

  test('app-thema/AC-27: a weak stop in a theme fails and names the theme and the value', () => {
    const value = `linear-gradient(${one}, ${bad})`;
    const theme = `[data-app-theme='x'] { --button-background-image: ${value}; }`;
    expect(themeImageProblems(theme, mode)).toStrictEqual([`theme x: ${weak(value)}`]);
  });
});
