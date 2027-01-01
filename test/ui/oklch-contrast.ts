import { resolveValue } from './token-resolve.ts';

// Contrast between two oklch() colours (WCAG 2.2), as in test/ui/contrast.test.ts: OKLCH → linear sRGB (Björn
// Ottosson), clipped to the sRGB range, then the relative luminance.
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

export function contrast(foreground: string, background: string): number {
  const luminance = (color: string) => {
    const [r, g, b] = linearRgb(color);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [high, low] = [luminance(foreground), luminance(background)].sort((x, y) => y - x);
  return ((high ?? 0) + 0.05) / ((low ?? 0) + 0.05);
}

// `color-mix(in oklab, A p%, B)` of two oklch() colours as one oklch() colour, as the browser computes it; any other
// value is returned unchanged.
export function mixedColor(value: string): string {
  const mix = /^color-mix\(in oklab, (oklch\([^)]*\)) ([\d.]+)%, (oklch\([^)]*\))\)$/.exec(value);
  if (mix === null) return value;
  const lab = (color: string): [number, number, number] => {
    const match = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(color);
    if (match === null) throw new Error(`not an oklch(): ${color}`);
    const [, l = 0, c = 0, h = 0] = match.map(Number);
    return [l, c * Math.cos((h * Math.PI) / 180), c * Math.sin((h * Math.PI) / 180)];
  };
  const share = Number(mix[2]) / 100;
  const [x, y] = [lab(mix[1] ?? ''), lab(mix[3] ?? '')];
  const blend = (at: 0 | 1 | 2) => x[at] * share + y[at] * (1 - share);
  const [a, b] = [blend(1), blend(2)];
  const hue = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  return `oklch(${blend(0).toFixed(6)} ${Math.hypot(a, b).toFixed(6)} ${hue.toFixed(6)})`;
}

// The text and surface colour that a `@utility` of a stylesheet sets; undefined when there is no such utility.
export function utilityColors(
  css: string,
  name: string,
): { fg: string | undefined; bg: string | undefined } | undefined {
  const body = new RegExp(`@utility ${name} \\{([^{}]*)\\}`).exec(css.replace(/\/\*[\s\S]*?\*\//g, ''))?.[1];
  if (body === undefined) return undefined;
  const declared = (property: string) =>
    new RegExp(`(?:^|;)\\s*${property}:\\s*([^;]+);`).exec(body)?.[1]?.replace(/\s+/g, ' ').trim();
  return { fg: declared('color'), bg: declared('background-color') };
}

const SIZES = new Set(['sm', 'base', 'lg', 'xl', '2xl']);

// Per tone of a recipe the colour values its classes draw: from a `@utility` of the stylesheet, or from `bg-x text-y`.
// A tone without both gives undefined, which the tests refuse.
export function toneColors(recipe: string, css: string): { tone: string; fg?: string; bg?: string }[] {
  const block = /tone:\s*\{([^}]*)\}/.exec(recipe)?.[1] ?? '';
  return [...block.matchAll(/^\s+(\w+): '([^']*)'/gm)].map(([, tone = '', names = '']) => {
    const classes = names.split(/\s+/);
    const utility = classes.map((name) => utilityColors(css, name)).find((found) => found !== undefined);
    const text = classes.find((name) => name.startsWith('text-') && !SIZES.has(name.slice(5)));
    const surface = classes.find((name) => name.startsWith('bg-'));
    const fg = utility?.fg ?? (text === undefined ? undefined : `var(--${text.slice(5)})`);
    const bg = utility?.bg ?? (surface === undefined ? undefined : `var(--${surface.slice(3)})`);
    return { tone, ...(fg === undefined ? {} : { fg }), ...(bg === undefined ? {} : { bg }) };
  });
}

// The colour a value draws with these resolved tokens.
export function drawn(tokens: Readonly<Record<string, string>>, value: string): string {
  return mixedColor(resolveValue(new Map(Object.entries(tokens)), value));
}
