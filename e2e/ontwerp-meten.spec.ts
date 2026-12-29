import { expect, test, type Browser, type Page } from '@playwright/test';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Spec ontwerp-overnemen/AC-10: the measuring script in the runner of `pnpm ui:check` (Chromium is not in the agent
// sandbox). The fixture has a known card colour, family and radius, a script that changes the background and an
// external image. Contract this test pins (proposal to the developer, within what the spec names):
//   loadSource(page, bron, { js })  bron is an absolute path to an .html file; blocks everything except file: requests
//     within the folder of the file → Promise<{ geblokkeerd: string[] }>
//   measurePage(page) → Promise<{ screenshots: { '375': Buffer, '1280': Buffer }, stijlen }>, stijlen as in stijlen.json
//     minus bron and geblokkeerd: { breedtes, kleuren: { tekst, vlak, rand }, lettertypen, afstanden, radii }
// JavaScript is a context option: the test creates the context itself with javaScriptEnabled and also passes { js }.
const MODULE = ['../scripts/kit', 'ontwerp-meten.mjs'].join('/');
const FIXTURE = path.join(import.meta.dirname, 'fixtures/ontwerp-voorbeeld.html');
const EXTERN = 'https://ontwerp-voorbeeld.invalid/logo.png';
// Does exist, but lies one folder above the fixture: only file: within the folder of the source may load.
const OUTSIDE = pathToFileURL(path.join(import.meta.dirname, 'buiten-de-map.png')).href;
const OTHER_HOST = 'file://ontwerp-host/elders.png';
const BOTTOM_EDGE = [5, 150, 105] as const;
const WIDE = 'https://ontwerp-breed.invalid/achtergrond.png';
// Colours of .verborgen (visibility: hidden) and .doorzichtig (opacity: 0): none of them may be in a colour list.
const INVISIBLE = [
  [123, 45, 67],
  [201, 99, 47],
  [77, 66, 155],
  [61, 133, 7],
  [250, 204, 21],
  [14, 116, 144],
] as const;
const CARD = [29, 78, 216] as const;
const SCRIPT_COLOR = [220, 38, 38] as const;

async function fn(name: string): Promise<(...args: unknown[]) => Promise<unknown>> {
  const loaded: unknown = await import(/* @vite-ignore */ MODULE).catch(() => null);
  expect(loaded, 'scripts/kit/ontwerp-meten.mjs loads').not.toBeNull();
  const found: unknown = typeof loaded === 'object' && loaded !== null ? Reflect.get(loaded, name) : undefined;
  expect(typeof found, `${name} is an exported function`).toBe('function');
  if (typeof found !== 'function') throw new Error(`${name} is missing`);
  return async (...args) => {
    const result: unknown = await Reflect.apply(found, undefined, args);
    return result;
  };
}

function field(value: unknown, ...keys: string[]): unknown {
  let current = value;
  for (const key of keys)
    current = typeof current === 'object' && current !== null ? Reflect.get(current, key) : undefined;
  return current;
}

function values(list: unknown): string[] {
  return Array.isArray(list) ? list.map((item: unknown) => String(field(item, 'waarde'))) : [];
}

// Reference: sRGB → OKLab → OKLCH after Björn Ottosson, as in test/scripts/ontwerp-meten.test.ts.
function referenceOklch([red, green, blue]: readonly [number, number, number]): number[] {
  const linear = (channel: number) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = [linear(red), linear(green), linear(blue)];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const lightness = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bAs = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const tint = (Math.atan2(bAs, a) * 180) / Math.PI;
  return [lightness, Math.hypot(a, bAs), tint < 0 ? tint + 360 : tint];
}

function containsColor(list: unknown, rgb: readonly [number, number, number]): boolean {
  const reference = referenceOklch(rgb);
  return values(list).some((value) => {
    const match = /^oklch\((\S+) (\S+) (\S+)\)$/.exec(value);
    if (match === null) return false;
    // Without chroma (white, black, grey) the hue means nothing: then compare only L and C.
    const parts = (reference[1] ?? 0) <= 0.002 ? 2 : 3;
    return [match[1], match[2], match[3]]
      .slice(0, parts)
      .map(Number)
      .every((part, index) => Math.abs(part - (reference[index] ?? Number.NaN)) <= 0.002);
  });
}

// naturalWidth per alt text: 0 means the image did not load. As text, because the node tsconfig has no DOM.
async function images(page: Page): Promise<Record<string, number>> {
  const list: unknown = await page.evaluate(
    '[...document.images].map((img) => [img.alt, img.complete ? img.naturalWidth : -1])',
  );
  const paren: unknown[] = Array.isArray(list) ? list : [];
  return Object.fromEntries(
    paren.map((pair) => (Array.isArray(pair) ? [String(pair[0]), Number(pair[1])] : ['', Number.NaN])),
  );
}

async function meet(browser: Browser, js: boolean) {
  const context = await browser.newContext({ javaScriptEnabled: js, viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  try {
    const loaded = await (await fn('loadSource'))(page, FIXTURE, { js });
    const loadedImages = await images(page);
    const measured = await (await fn('measurePage'))(page);
    return { blocked: field(loaded, 'geblokkeerd'), measured, images: loadedImages };
  } finally {
    await context.close();
  }
}

function pngSize(value: unknown): number {
  if (!Buffer.isBuffer(value)) return 0;
  // PNG signature: \x89PNG
  return value.subarray(0, 4).toString('latin1') === '\u0089PNG' ? value.length : 0;
}

test.describe('ontwerp-meten on a local fixture', () => {
  test('ontwerp-overnemen/AC-10: screenshots at 375 and 1280 px and styles with color, family and radius', async ({
    browser,
  }) => {
    const { measured } = await meet(browser, false);

    expect(pngSize(field(measured, 'screenshots', '375'))).toBeGreaterThan(0);
    expect(pngSize(field(measured, 'screenshots', '1280'))).toBeGreaterThan(0);
    expect(field(measured, 'stijlen', 'breedtes')).toStrictEqual([375, 1280]);
    expect(containsColor(field(measured, 'stijlen', 'kleuren', 'vlak'), CARD)).toBe(true);
    expect(values(field(measured, 'stijlen', 'lettertypen', 'families'))).toContain('Voorbeeldletter, serif');
    expect(values(field(measured, 'stijlen', 'radii'))).toContain('0.75rem');
  });

  test('ontwerp-overnemen/AC-10: the external image is listed under geblokkeerd', async ({ browser }) => {
    const { blocked } = await meet(browser, false);

    expect(blocked).toContain(EXTERN);
  });

  test('ontwerp-overnemen/AC-10: a file outside the folder of the source is blocked and not loaded', async ({
    browser,
  }) => {
    const { blocked, images: loaded } = await meet(browser, false);

    expect(blocked).toContain(OUTSIDE);
    expect(loaded['Outside the folder']).toBe(0);
    // Counter-check: inside the folder it does load, so the 0 above comes from the block.
    expect(loaded['Inside the folder']).toBeGreaterThan(0);
    expect(blocked).not.toContain(pathToFileURL(path.join(import.meta.dirname, 'fixtures/ontwerp-binnen.png')).href);
  });

  test('ontwerp-overnemen/AC-10: a file: URL with a host is refused without an error', async ({ browser }) => {
    const { blocked, images: loaded } = await meet(browser, false);

    expect(blocked).toContain(OTHER_HOST);
    expect(loaded['Other host']).toBe(0);
  });

  test('ontwerp-overnemen/AC-10: an element with only a bottom border counts that color under rand', async ({
    browser,
  }) => {
    const { measured } = await meet(browser, false);

    expect(containsColor(field(measured, 'stijlen', 'kleuren', 'rand'), BOTTOM_EDGE)).toBe(true);
  });

  test('ontwerp-overnemen/AC-10: execute with Chromium writes 375.png, 1280.png and stijlen.json', async ({
    playwright,
  }, testInfo) => {
    const out = testInfo.outputPath('x');
    const messages: string[] = [];

    const code = await (
      await fn('execute')
    )([FIXTURE, '--naam', 'x', '--uit', out], {
      launcher: playwright.chromium,
      isIgnored: () => true,
      report: (line: string) => messages.push(line),
    });

    expect(code, messages.join('\n')).toBe(0);
    for (const png of ['375.png', '1280.png']) expect(statSync(path.join(out, png)).size).toBeGreaterThan(0);
    const json: unknown = JSON.parse(readFileSync(path.join(out, 'stijlen.json'), 'utf8'));
    const measured = String(field(json, 'gemeten'));
    expect(String(field(json, 'bron'))).toMatch(/ontwerp-voorbeeld\.html$/);
    expect(new Date(measured).toISOString()).toBe(measured);
    expect(field(json, 'geblokkeerd')).toContain(EXTERN);
    expect(field(json, 'breedtes')).toStrictEqual([375, 1280]);
    expect(containsColor(field(json, 'kleuren', 'vlak'), CARD)).toBe(true);
  });

  test('ontwerp-overnemen/AC-10: invisible elements do not count in the colors', async ({ browser }) => {
    const { measured } = await meet(browser, false);
    const colors = field(measured, 'stijlen', 'kleuren');

    expect(values(field(colors, 'tekst')).length).toBeGreaterThan(0);
    for (const kind of ['tekst', 'vlak', 'rand'])
      for (const rgb of INVISIBLE)
        expect(containsColor(field(colors, kind), rgb), `${kind} ${rgb.join(',')}`).toBe(false);
  });

  test('ontwerp-overnemen/AC-10: a request that only arises at 1280 px is in stijlen.json under geblokkeerd', async ({
    playwright,
  }, testInfo) => {
    const out = testInfo.outputPath('breed');
    const messages: string[] = [];

    const code = await (
      await fn('execute')
    )([FIXTURE, '--naam', 'breed', '--uit', out], {
      launcher: playwright.chromium,
      isIgnored: () => true,
      report: (line: string) => messages.push(line),
    });
    const json: unknown = JSON.parse(readFileSync(path.join(out, 'stijlen.json'), 'utf8'));

    expect(code, messages.join('\n')).toBe(0);
    expect(field(json, 'geblokkeerd')).toContain(EXTERN);
    expect(field(json, 'geblokkeerd')).toContain(WIDE);
  });

  test('ontwerp-overnemen/AC-10: the background from the script only appears with --js', async ({ browser }) => {
    const without = await meet(browser, false);
    const withIt = await meet(browser, true);

    expect(containsColor(field(without.measured, 'stijlen', 'kleuren', 'vlak'), [255, 255, 255])).toBe(true);
    expect(containsColor(field(without.measured, 'stijlen', 'kleuren', 'vlak'), SCRIPT_COLOR)).toBe(false);
    expect(containsColor(field(withIt.measured, 'stijlen', 'kleuren', 'vlak'), SCRIPT_COLOR)).toBe(true);
  });
});
