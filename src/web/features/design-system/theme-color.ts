// Spec app-thema, part E: the color sums of the section "Adjust the look", without DOM. Colors are `oklch(L C H)`, or
// `#rrggbb` where the name says hex.

// What a color is judged on; one that cannot be read is absent.
export interface Surfaces {
  readonly background?: string;
  readonly card?: string;
  readonly popover?: string;
  readonly secondary?: string;
  // For the hover of a table row, `bg-row-hover`.
  readonly accent?: string;
}

type Triple = readonly [number, number, number];

// The shares of the two hovers, as in button-recipe.ts (`bg-primary/90`) and index.css (`bg-row-hover`).
const BUTTON_HOVER = 0.9;
const ROW_HOVER = 0.45;

const encode = (value: number) => (value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055);
const decode = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);

// OKLab ↔ linear sRGB (Björn Ottosson); outside the sRGB range is clipped.
function labFromRgb([r, g, b]: Triple): Triple {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function rgbFromLab([L, a, b]: Triple): Triple {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clip = (value: number) => Math.min(1, Math.max(0, value));
  return [
    clip(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    clip(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    clip(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

// A number, or a percentage as a build may write the lightness.
const OKLCH = /^oklch\(\s*([\d.]+%?)\s+([\d.]+)\s+([\d.]+)\s*\)$/;

function lab(color: string): Triple | null {
  const found = OKLCH.exec(color);
  if (found === null) return null;
  const [, l = '', c = '', h = ''] = found;
  const lightness = l.endsWith('%') ? Number(l.slice(0, -1)) / 100 : Number(l);
  const angle = (Number(h) * Math.PI) / 180;
  return [lightness, Number(c) * Math.cos(angle), Number(c) * Math.sin(angle)];
}

// null: not `#` with six hex digits.
export function hexToOklch(hex: string): string | null {
  if (!/^#[\da-f]{6}$/i.test(hex)) return null;
  const channel = (at: number) => decode(Number.parseInt(hex.slice(at, at + 2), 16) / 255);
  const [l, a, b] = labFromRgb([channel(1), channel(3), channel(5)]);
  const hue = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  const round = (value: number) => String(Number(value.toFixed(4)));
  return `oklch(${round(l)} ${round(Math.hypot(a, b))} ${round(hue)})`;
}

// null: not a color of the form `oklch(L C H)`.
export function oklchToHex(color: string): string | null {
  const found = lab(color);
  if (found === null) return null;
  const byte = (value: number) =>
    Math.round(encode(value) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${rgbFromLab(found).map(byte).join('')}`;
}

// WCAG 2.2 contrast of two colors in linear sRGB.
function contrast(one: Triple, two: Triple): number {
  const luminance = ([r, g, b]: Triple) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const [high, low] = [luminance(one), luminance(two)];
  return (Math.max(high, low) + 0.05) / (Math.min(high, low) + 0.05);
}

const readable = (colors: readonly (string | undefined)[]) =>
  colors.map((color) => lab(color ?? '')).filter((color) => color !== null);

// The lowest contrast of this text on the button: at rest, and on hover with a surface showing through, blended in the
// encoded sRGB values as the browser composites.
function onButton(color: Triple, text: Triple, { background, card, popover }: Surfaces): number {
  const top = rgbFromLab(color);
  const hovered = readable([background, card, popover]).map((surface): Triple => {
    const under = rgbFromLab(surface);
    const mix = (at: 0 | 1 | 2) => decode(BUTTON_HOVER * encode(top[at]) + (1 - BUTTON_HOVER) * encode(under[at]));
    return [mix(0), mix(1), mix(2)];
  });
  return Math.min(...[top, ...hovered].map((fill) => contrast(rgbFromLab(text), fill)));
}

// `color-mix(in oklab, accent 45%, card)`, the hover of a table row.
function rowHover({ accent, card }: Surfaces): Triple | null {
  const [over, under] = [lab(accent ?? ''), lab(card ?? '')];
  if (over === null || under === null) return null;
  const mix = (at: 0 | 1 | 2) => ROW_HOVER * over[at] + (1 - ROW_HOVER) * under[at];
  return [mix(0), mix(1), mix(2)];
}

// Black or white: the one whose lowest contrast on the button, at rest and on hover, is higher.
export function textOn(color: string, surfaces: Surfaces): 'oklch(1 0 0)' | 'oklch(0 0 0)' {
  const fill = lab(color);
  if (fill === null) throw new Error(`textOn needs an oklch() color: ${color}`);
  const white = onButton(fill, [1, 0, 0], surfaces);
  return white >= onButton(fill, [0, 0, 0], surfaces) ? 'oklch(1 0 0)' : 'oklch(0 0 0)';
}

// Whether the text on the button, or the color as a link on one of the surfaces, is below 4.5. A color that cannot be
// read gives no verdict.
export function hardToRead(color: string, text: string, surfaces: Surfaces): boolean {
  const [fill, words] = [lab(color), lab(text)];
  if (fill === null || words === null) return false;
  const { background, card, popover, secondary } = surfaces;
  const hover = rowHover(surfaces);
  const behind = [...readable([background, card, popover, secondary]), ...(hover === null ? [] : [hover])];
  return (
    onButton(fill, words, surfaces) < 4.5 ||
    behind.some((surface) => contrast(rgbFromLab(fill), rgbFromLab(surface)) < 4.5)
  );
}
