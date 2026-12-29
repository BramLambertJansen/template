// Measuring script for the skill adopt-design (docs/template/specs/ontwerp-overnemen.md): screenshots at 375 and 1280 px and a
// summary of the computed styles of a design reference, as a basis for theme tokens.
// Usage: node scripts/kit/measure-design.mjs <bron.html|https-url> --naam <bron> [--js] [--uit <map>]
// Output in --uit (default .runner-output/ontwerp/<naam>/, ignored by git): 375.png, 1280.png and stijlen.json.
// Exit codes: 0 done, 1 measuring failed (e.g. a time-out while loading), 2 invalid input, 3 no Chromium.
// Chromium comes lazily from @playwright/test (no new dependency). JavaScript is off by default; service workers are
// blocked. For a file only file: inside the file's directory is allowed, for an https URL only the same origin
// (also per redirect step); the rest aborts the context route and is listed under `geblokkeerd`. What goes around the route
// (DNS prefetch, preconnect) is stopped by the resolver rule Chromium starts with: no host, or for a URL only that host.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs as nodeParseArgs } from 'node:util';
import { dutchFlags } from '../../rails/hooks/lib/bilingual.mjs';

export const USAGE =
  'Usage: node scripts/kit/measure-design.mjs <bron.html|https-url> --naam <bron> [--js] [--uit <map>]';
export const INVALID_NAME = "Invalid --naam: only lower case letters, digits and '-'.";
export const ONLY_HTML = 'Only a local .html file or an https URL.';
export const NO_CHROMIUM =
  'No Chromium available: read the source statically (skill adopt-design) or run on a device with Playwright browsers.';
/** @param {string} map */
export const notIgnored = (map) =>
  `Output directory ${map} is not ignored by git; screenshots do not belong in the repo.`;

const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const WIDTHS = [375, 1280];
const HEIGHT = 900;
const REM = 16;
const MAX_REDIRECTS = 20;
// Requests that a new width triggers (media queries, srcset) get a moment to reach the route.
const RUST_MS = 250;

/** @typedef {{ waarde: string, aantal: number }} Telling */
/** @typedef {Record<string, string>} Element computed styles of one visible element, in camelCase */
/** @typedef {{ source: string, name: string, js: boolean, out: string }} Options */
/** @typedef {{ ok: false, code: 2, message: string }} Refusal */

/** @param {string} message @returns {Refusal} */
const refuse = (message) => ({ ok: false, code: 2, message });

/** An https URL is normalized, a local .html file made absolute; anything else is null. @param {string} source */
function normalizeSource(source) {
  if (/^[a-z][a-z0-9+.-]+:/i.test(source)) {
    if (!URL.canParse(source)) return null;
    const url = new URL(source);
    return url.protocol === 'https:' ? url.href : null;
  }
  return /\.html?$/i.test(source) ? path.resolve(source) : null;
}

/**
 * `--name` and `--out` read as `--naam` and `--uit`, also in the `=` form (spec english-conversion-expand, AC-19); both
 * names of one flag is a usage error with the notice of the table (AC-35).
 * @param {string[]} argv @returns {{ args: string[] } | Refusal}
 */
function toDutchFlags(argv) {
  try {
    return { args: dutchFlags('measure-design.mjs', argv, ['designMeasureFlags']) };
  } catch (error) {
    return refuse(error instanceof Error ? error.message : String(error));
  }
}

// The flags as they are typed: keys of `parseArgs`, not names of this file.
const NAME_KEY = 'naam';
const OUT_KEY = 'uit';

/** @param {string[]} argv */
function readArgv(argv) {
  try {
    return nodeParseArgs({
      args: argv,
      options: { [NAME_KEY]: { type: 'string' }, [OUT_KEY]: { type: 'string' }, js: { type: 'boolean' } },
      allowPositionals: true,
      strict: true,
    });
  } catch {
    return null;
  }
}

/**
 * Reads the arguments without node and script (process.argv.slice(2)); does not check whether the source exists.
 * @param {string[]} argv
 * @returns {{ ok: true, options: Options } | Refusal}
 */
export function parseArgs(argv) {
  const translated = toDutchFlags(argv);
  if (!('args' in translated)) return translated;
  const parsed = readArgv(translated.args);
  if (parsed === null) return refuse(USAGE);
  const { values, positionals } = parsed;
  const [rawSource] = positionals;
  const name = values[NAME_KEY];
  if (positionals.length !== 1 || rawSource === undefined || name === undefined) return refuse(USAGE);
  if (!NAME.test(name)) return refuse(INVALID_NAME);
  const source = normalizeSource(rawSource);
  if (source === null) return refuse(ONLY_HTML);
  const out = values[OUT_KEY] ?? path.join('.runner-output', 'ontwerp', name);
  return { ok: true, options: { source, name, js: values.js === true, out } };
}

/** @param {number} number */
const around = (number) => Number(number.toFixed(3));

/** @param {number} channel 0..255 */
function linear(channel) {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** sRGB → OKLab → OKLCH (Björn Ottosson). @param {number[]} rgb @returns {[number, number, number]} */
function oklch([red = 0, green = 0, blue = 0]) {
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

/**
 * `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()`/`rgba()` (commas or spaces) → [r, g, b, alpha].
 * @param {string} css
 * @returns {[number, number, number, number] | null}
 */
function readRgb(css) {
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(css)?.[1];
  if (hex !== undefined) {
    const fullPath = hex.length <= 4 ? [...hex].map((char) => char + char).join('') : hex;
    const parts = (fullPath.match(/../g) ?? []).map((pair) => Number.parseInt(pair, 16));
    return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0, parts.length === 4 ? (parts[3] ?? 255) / 255 : 1];
  }
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i.exec(css);
  if (rgb === null) return null;
  const alpha = rgb[4] === undefined ? 1 : Number.parseFloat(rgb[4]) / (rgb[4].endsWith('%') ? 100 : 1);
  return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), alpha];
}

/** Alpha after `/` in a colour function (`/ 0.5`, `/ 50%`); without alpha 1. @param {string} css */
function alphaOf(css) {
  const raw = /\/\s*([\d.]+%?)\s*\)$/.exec(css)?.[1];
  return raw === undefined ? 1 : Number.parseFloat(raw) / (raw.endsWith('%') ? 100 : 1);
}

/** `oklab(L a b [/ α])` → [L, C, H, alpha]. @param {string} css @returns {[number, number, number, number] | null} */
function readOklab(css) {
  const parts = /^oklab\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)/.exec(css);
  if (parts === null) return null;
  const [l, a, b] = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
  const tint = (Math.atan2(b, a) * 180) / Math.PI;
  return [l, Math.hypot(a, b), tint < 0 ? tint + 360 : tint, alphaOf(css)];
}

/** [L, C, H, alpha] as `oklch(L C H[ / a])` with three decimals. @param {[number, number, number, number]} lcha */
function writeOklch([l, c, h, alpha]) {
  const chroma = around(c);
  const tint = chroma === 0 ? 0 : around(h) % 360;
  const part = alpha < 1 ? ` / ${String(around(alpha))}` : '';
  return `oklch(${String(around(l))} ${String(chroma)} ${String(tint)}${part})`;
}

/**
 * A CSS colour as `oklch(L C H)` (three decimals, with alpha `/ a`). Hex, `rgb()`, `rgba()` and `oklab()` are
 * converted, `oklch()` stays. Another colour format (`color()`, `lab()`, `lch()`, `color-mix()` …) stays the raw
 * value, so that the mapping still sees it. Fully transparent (alpha 0, `transparent`) or empty is null.
 * @param {string} css
 */
export function toOklch(css) {
  const input = css.trim().toLowerCase();
  if (input === '' || input === 'transparent') return null;
  const rgba = readRgb(input);
  if (rgba !== null) {
    if (rgba[3] <= 0) return null;
    const [l, c, h] = oklch(rgba);
    return writeOklch([l, c, h, rgba[3]]);
  }
  if (alphaOf(input) <= 0) return null;
  const lab = readOklab(input);
  if (lab !== null) return writeOklch(lab);
  return /^[a-z-]+\(.*\)$/.test(input) ? input : null;
}

/** `16px` → `1rem`; `0px` and `auto` do not count, and here neither does `normal` (line height `normal` stays separate). @param {string} value */
function toRem(value) {
  if (value === '' || value === 'auto' || value === 'normal') return null;
  const px = /^(-?[\d.]+)px$/.exec(value)?.[1];
  if (px === undefined) return value;
  const rem = Number((Number(px) / REM).toFixed(4));
  return rem === 0 ? null : `${String(rem)}rem`;
}

/** `"Inter", sans-serif` → `Inter, sans-serif`. @param {string} family */
const withoutQuotes = (family) =>
  family
    .split(',')
    .map((part) => part.trim().replace(/^["']|["']$/g, ''))
    .filter((part) => part !== '')
    .join(', ');

/** Shorthand like `16px 8px` or `8px / 4px` into separate values. @param {string | undefined} value */
const parts = (value) => (value ?? '').split(/[\s/]+/).filter((part) => part !== '');

/** Counts values and sorts descending by count, then by value. @param {(string | null)[]} list @returns {Telling[]} */
function tel(list) {
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const value of list) if (value !== null) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts]
    .map(([value, count]) => ({ waarde: value, aantal: count }))
    .sort((a, b) => b.aantal - a.aantal || (a.waarde < b.waarde ? -1 : a.waarde > b.waarde ? 1 : 0));
}

/**
 * Summarizes the computed styles of visible elements; the order of the input does not matter.
 * @param {Element[]} elements
 */
export function summarizeStyles(elements) {
  /** @param {string} key */
  const column = (key) => elements.map((element) => element[key] ?? '');
  const color = (/** @type {string} */ key) => tel(column(key).map(toOklch));
  const distances = ['padding', 'margin', 'gap'].flatMap((key) => column(key).flatMap(parts));
  return {
    kleuren: { tekst: color('color'), vlak: color('backgroundColor'), rand: color('borderColor') },
    lettertypen: {
      families: tel(column('fontFamily').map((family) => withoutQuotes(family) || null)),
      maten: tel(column('fontSize').map(toRem)),
      gewichten: tel(column('fontWeight').map((weight) => weight || null)),
      regelhoogtes: tel(column('lineHeight').map((height) => (height === 'normal' ? height : toRem(height)))),
    },
    afstanden: tel(distances.map(toRem)),
    radii: tel(column('borderRadius').flatMap(parts).map(toRem)),
  };
}

/**
 * An output directory must be ignored by git: screenshots of references do not belong in the repo (OV-1).
 * @param {string} filePath
 * @param {(filePath: string) => boolean} isIgnored
 * @returns {{ ok: true } | Refusal}
 */
export function outputPermitted(filePath, isIgnored) {
  return isIgnored(filePath) ? { ok: true } : refuse(notIgnored(filePath));
}

/** @param {string} filePath */
function gitIgnores(filePath) {
  try {
    execFileSync('git', ['check-ignore', '-q', '--', filePath], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** A file: URL as a local path; a host (`file://andere-host/…`) or an unreadable URL is null. @param {string} url */
function localPath(url) {
  try {
    return fileURLToPath(url);
  } catch {
    return null;
  }
}

/**
 * Whether this request may pass. For a file only file: inside the file's directory, but no hidden file or folder there
 * (settings, git), for a URL only the same origin.
 * @param {string} source absolute path to an .html file or an https URL
 * @param {string} url
 */
export function requestPermitted(source, url) {
  if (source.startsWith('https:')) return URL.canParse(url) && new URL(url).origin === new URL(source).origin;
  const filePath = url.startsWith('file:') ? localPath(url) : null;
  // Realpath on both sides: a symlink in the directory that points outside counts as outside. A file that does not
  // exist has nothing to load and is refused.
  const target = filePath === null ? null : realPath(filePath);
  if (target === null) return false;
  const map = path.dirname(source);
  const relative = path.relative(realPath(map) ?? path.resolve(map), target);
  return !path.isAbsolute(relative) && !relative.split(path.sep).some((part) => part.startsWith('.'));
}

/** @param {string} filePath @returns {string | null} */
function realPath(filePath) {
  try {
    return realpathSync(filePath);
  } catch {
    return null;
  }
}

/** @typedef {{ status: number, headers: Record<string, string> }} Step */

/**
 * Follows a redirect chain under its own control: `fetch` fetches one step without following a redirect. A target that
 * `requestPermitted` refuses is not fetched but logged; after 20 steps it stops (permitted: false) and the target
 * no longer fetched is under `geblokkeerd`. `url` is the step that gave the final response.
 * @template {Step} T
 * @param {string} source
 * @param {string} url
 * @param {(url: string) => Promise<T>} fetch
 * @returns {Promise<{ permitted: boolean, answer?: T, url?: string, blocked: string[] }>}
 */
export async function followRedirects(source, url, fetch) {
  let current = url;
  for (let step = 0; step < MAX_REDIRECTS; step += 1) {
    if (!requestPermitted(source, current)) return { permitted: false, blocked: [current] };
    const answer = await fetch(current);
    const location = answer.headers['location'];
    if (answer.status < 300 || answer.status >= 400 || location === undefined)
      return { permitted: true, answer, url: current, blocked: [] };
    current = URL.canParse(location, current) ? new URL(location, current).href : location;
  }
  return { permitted: false, blocked: [current] };
}

/**
 * The URL where the page really is: the redirect chain from the source, under its own control. `loadSource` navigates
 * there directly, so that relative URLs resolve against the right directory. A 3xx to the browser cannot work: a followed
 * redirect does not pass the route. When the chain leaves the origin or hits the limit, or the page answers with an error
 * status, an error (exit code 1): otherwise the error page would be measured as the design.
 * @param {string} source
 * @param {(url: string) => Promise<Step>} fetch
 */
export async function startUrl(source, fetch) {
  const outcome = await followRedirects(source, source, fetch);
  const status = outcome.answer?.status ?? 0;
  if (status >= 400) throw new Error(`Source answers with status ${String(status)}: ${outcome.url ?? source}`);
  if (outcome.permitted && outcome.url !== undefined) return outcome.url;
  throw new Error(`Source points outside the origin: ${outcome.blocked.join(', ')}`);
}

/**
 * The resolver rule for Chromium: no host at all, or for an https URL only that host. WebRTC (STUN to an
 * IP address) goes around route and resolver; without a proxy the policy rule turns UDP off for it.
 * @param {string} source
 */
export function chromiumArgs(source) {
  const line = source.startsWith('https:') ? `MAP * ~NOTFOUND, EXCLUDE ${new URL(source).hostname}` : 'MAP * ~NOTFOUND';
  return [`--host-resolver-rules=${line}`, '--force-webrtc-ip-handling-policy=disable_non_proxied_udp'];
}

/**
 * An https request with the whole redirect chain under its own control (Playwright does not intercept a followed redirect):
 * every step via `route.fetch` without redirect, and only the last response goes to the browser.
 * @param {import('@playwright/test').Route} route
 * @param {string} source
 * @param {Set<string>} blocked
 */
async function fetchPage(route, source, blocked) {
  const outcome = await followRedirects(source, route.request().url(), async (url) => {
    const response = await route.fetch({ url, maxRedirects: 0 });
    return { status: response.status(), headers: response.headers(), response };
  });
  for (const url of outcome.blocked) blocked.add(url);
  if (!outcome.permitted || outcome.answer === undefined) return route.abort('blockedbyclient');
  return route.fulfill({ response: outcome.answer.response });
}

/**
 * Routes everything in the context of the page (so also popups and frames): allowed passes, the rest is aborted
 * and logged. A redirect step that still goes around the route is also logged.
 * @param {import('@playwright/test').BrowserContext} context
 * @param {string} source
 * @param {{ js: boolean, blocked: Set<string> }} options
 */
async function route(context, source, { js, blocked }) {
  await context.route('**/*', async (route) => {
    const request = route.request();
    const script = !js && request.resourceType() === 'script';
    if (script || !requestPermitted(source, request.url())) {
      blocked.add(request.url());
      return route.abort('blockedbyclient');
    }
    return source.startsWith('https:') ? fetchPage(route, source, blocked) : route.continue();
  });
  context.on('request', (request) => {
    if (request.redirectedFrom() !== null && !requestPermitted(source, request.url())) blocked.add(request.url());
  });
  await context.routeWebSocket(/.*/, (socket) => {
    blocked.add(socket.url());
    return socket.close();
  });
}

/**
 * Loads the source in an existing page. JavaScript and service workers are context options (`javaScriptEnabled`,
 * `serviceWorkers: 'block'`); without `js` script files are aborted too. Every aborted request is in
 * `geblokkeerd`. That list is live: read it only after `measurePage`, because another width can trigger new requests.
 * @param {import('@playwright/test').Page} page
 * @param {string} source absolute path to an .html file or an https URL
 * @param {{ js: boolean }} options
 * @returns {Promise<{ readonly blocked: string[] }>}
 */
export async function loadSource(page, source, { js }) {
  /** @type {Set<string>} */
  const blocked = new Set();
  const context = page.context();
  await route(context, source, { js, blocked });
  const fetch = async (/** @type {string} */ url) => {
    const response = await context.request.fetch(url, { maxRedirects: 0 });
    return { status: response.status(), headers: response.headers() };
  };
  const start = source.startsWith('https:') ? await startUrl(source, fetch) : pathToFileURL(source).href;
  await page.goto(start, { waitUntil: 'load' });
  return {
    get blocked() {
      return [...blocked].sort();
    },
  };
}

// Runs in the browser (as text, because the node tsconfig knows no DOM): computed styles of visible elements.
// Visible: not `display: none`, not `visibility: hidden`, no `opacity: 0` (also not via an ancestor) and with
// width. A border only counts when it has width (the first side top, right, bottom, left); otherwise
// currentColor would count every text colour as a border colour.
const ELEMENTS_IN_BROWSER = `[...document.querySelectorAll('body, body *')]
  .filter((el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true })
    && el.getBoundingClientRect().width > 0)
  .map((el) => {
    const s = getComputedStyle(el);
    const zijde = ['Top', 'Right', 'Bottom', 'Left'].find((z) => parseFloat(s['border' + z + 'Width']) > 0);
    const rand = zijde === undefined ? 'transparent' : s['border' + zijde + 'Color'];
    return { color: s.color, backgroundColor: s.backgroundColor, borderColor: rand, fontFamily: s.fontFamily,
      fontSize: s.fontSize, fontWeight: s.fontWeight, lineHeight: s.lineHeight, padding: s.padding,
      margin: s.margin, gap: s.gap, borderRadius: s.borderRadius };
  })`;

/**
 * Measures the loaded page at every width: a screenshot of the whole page and the computed styles, summarized.
 * @param {import('@playwright/test').Page} page
 */
export async function measurePage(page) {
  /** @type {Record<string, Buffer>} */
  const screenshots = {};
  /** @type {Element[]} */
  const elements = [];
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: HEIGHT });
    screenshots[String(width)] = await page.screenshot({ fullPage: true });
    await page.waitForTimeout(RUST_MS);
    /** @type {Element[]} */
    const measured = await page.evaluate(ELEMENTS_IN_BROWSER);
    elements.push(...measured);
  }
  return { screenshots, styles: { breedtes: WIDTHS, ...summarizeStyles(elements) } };
}

/**
 * @param {import('@playwright/test').Browser} browser
 * @param {Options} options
 */
async function measureAndWrite(browser, { source, js, out }) {
  const context = await browser.newContext({
    javaScriptEnabled: js,
    serviceWorkers: 'block',
    viewport: { width: WIDTHS[0] ?? 375, height: HEIGHT },
  });
  const page = await context.newPage();
  const loaded = await loadSource(page, source, { js });
  const { screenshots, styles } = await measurePage(page);
  // Only after both widths: requests that arise only at 1280 px are in it too.
  const { blocked } = loaded;
  mkdirSync(out, { recursive: true });
  for (const [width, png] of Object.entries(screenshots)) writeFileSync(path.join(out, `${width}.png`), png);
  // The fields of the file keep their Dutch names until phase 8 of the English conversion (spec D8).
  const json = { bron: source, gemeten: new Date().toISOString(), ...styles, geblokkeerd: blocked };
  writeFileSync(path.join(out, 'stijlen.json'), `${JSON.stringify(json, null, 2)}\n`);
}

/**
 * The CLI as a function, with the browser and git injected for tests; returns the exit code.
 * @param {string[]} argv
 * @param {{ launcher: { launch(options: { args: string[] }): Promise<import('@playwright/test').Browser> }, isIgnored: (filePath: string) => boolean, report: (line: string) => void }} deps
 */
export async function execute(argv, { launcher, isIgnored, report }) {
  const parsed = parseArgs(argv);
  const permitted = parsed.ok ? outputPermitted(parsed.options.out, isIgnored) : parsed;
  if (!permitted.ok) {
    report(permitted.message);
    return permitted.code;
  }
  if (!parsed.ok) return 2;
  const { options } = parsed;
  if (!options.source.startsWith('https:') && !existsSync(options.source)) {
    report(ONLY_HTML);
    return 2;
  }
  /** @type {import('@playwright/test').Browser} */
  let browser;
  try {
    browser = await launcher.launch({ args: chromiumArgs(options.source) });
  } catch {
    report(NO_CHROMIUM);
    return 3;
  }
  try {
    await measureAndWrite(browser, options);
  } catch (error) {
    report(`Measuring failed: ${(error instanceof Error ? error.message : String(error)).split('\n')[0] ?? ''}`);
    return 1;
  } finally {
    await browser.close();
  }
  report(`✓ ${path.join(options.out, '375.png')}, 1280.png and stijlen.json`);
  return 0;
}

if (import.meta.main) {
  process.exitCode = await execute(process.argv.slice(2), {
    // Lazy: without Playwright browsers (agent sandbox) only this step fails, with exit code 3.
    launcher: { launch: async (options) => (await import('@playwright/test')).chromium.launch(options) },
    isIgnored: gitIgnores,
    report: (line) => {
      console.error(line);
    },
  });
}
