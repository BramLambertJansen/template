// Measuring script for the skill adopt-design (docs/template/specs/ontwerp-overnemen.md): screenshots at 375 and 1280 px and a
// summary of the computed styles of a design reference, as a basis for theme tokens.
// Usage: node scripts/kit/ontwerp-meten.mjs <bron.html|https-url> --naam <bron> [--js] [--uit <map>]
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

export const GEBRUIK =
  'Usage: node scripts/kit/ontwerp-meten.mjs <bron.html|https-url> --naam <bron> [--js] [--uit <map>]';
export const ONGELDIGE_NAAM = "Invalid --naam: only lower case letters, digits and '-'.";
export const ALLEEN_HTML = 'Only a local .html file or an https URL.';
export const GEEN_CHROMIUM =
  'No Chromium available: read the source statically (skill adopt-design) or run on a device with Playwright browsers.';
/** @param {string} map */
export const nietGenegeerd = (map) =>
  `Output directory ${map} is not ignored by git; screenshots do not belong in the repo.`;

const NAAM = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const BREEDTES = [375, 1280];
const HOOGTE = 900;
const REM = 16;
const MAX_REDIRECTS = 20;
// Requests that a new width triggers (media queries, srcset) get a moment to reach the route.
const RUST_MS = 250;

/** @typedef {{ waarde: string, aantal: number }} Telling */
/** @typedef {Record<string, string>} Element computed styles of one visible element, in camelCase */
/** @typedef {{ bron: string, naam: string, js: boolean, uit: string }} Opties */
/** @typedef {{ ok: false, code: 2, melding: string }} Weigering */

/** @param {string} melding @returns {Weigering} */
const weiger = (melding) => ({ ok: false, code: 2, melding });

/** An https URL is normalized, a local .html file made absolute; anything else is null. @param {string} bron */
function normaliseerBron(bron) {
  if (/^[a-z][a-z0-9+.-]+:/i.test(bron)) {
    if (!URL.canParse(bron)) return null;
    const url = new URL(bron);
    return url.protocol === 'https:' ? url.href : null;
  }
  return /\.html?$/i.test(bron) ? path.resolve(bron) : null;
}

/**
 * `--name` and `--out` read as `--naam` and `--uit`, also in the `=` form (spec english-conversion-expand, AC-19); both
 * names of one flag is a usage error with the notice of the table (AC-35).
 * @param {string[]} argv @returns {{ args: string[] } | Weigering}
 */
function nederlandseVlaggen(argv) {
  try {
    return { args: dutchFlags('ontwerp-meten.mjs', argv, ['designMeasureFlags']) };
  } catch (fout) {
    return weiger(fout instanceof Error ? fout.message : String(fout));
  }
}

// The flags as they are typed: keys of `parseArgs`, not names of this file.
const NAME_KEY = 'naam';
const OUT_KEY = 'uit';

/** @param {string[]} argv */
function leesArgv(argv) {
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
 * @returns {{ ok: true, opties: Opties } | Weigering}
 */
export function parseArgs(argv) {
  const vertaald = nederlandseVlaggen(argv);
  if (!('args' in vertaald)) return vertaald;
  const gelezen = leesArgv(vertaald.args);
  if (gelezen === null) return weiger(GEBRUIK);
  const { values, positionals } = gelezen;
  const [ruweBron] = positionals;
  const naam = values[NAME_KEY];
  if (positionals.length !== 1 || ruweBron === undefined || naam === undefined) return weiger(GEBRUIK);
  if (!NAAM.test(naam)) return weiger(ONGELDIGE_NAAM);
  const bron = normaliseerBron(ruweBron);
  if (bron === null) return weiger(ALLEEN_HTML);
  const uit = values[OUT_KEY] ?? path.join('.runner-output', 'ontwerp', naam);
  return { ok: true, opties: { bron, naam, js: values.js === true, uit } };
}

/** @param {number} getal */
const rond = (getal) => Number(getal.toFixed(3));

/** @param {number} kanaal 0..255 */
function lineair(kanaal) {
  const c = kanaal / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** sRGB → OKLab → OKLCH (Björn Ottosson). @param {number[]} rgb @returns {[number, number, number]} */
function oklch([rood = 0, groen = 0, blauw = 0]) {
  const [r, g, b] = [lineair(rood), lineair(groen), lineair(blauw)];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const lichtheid = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bAs = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const tint = (Math.atan2(bAs, a) * 180) / Math.PI;
  return [lichtheid, Math.hypot(a, bAs), tint < 0 ? tint + 360 : tint];
}

/**
 * `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()`/`rgba()` (commas or spaces) → [r, g, b, alpha].
 * @param {string} css
 * @returns {[number, number, number, number] | null}
 */
function leesRgb(css) {
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(css)?.[1];
  if (hex !== undefined) {
    const vol = hex.length <= 4 ? [...hex].map((teken) => teken + teken).join('') : hex;
    const delen = (vol.match(/../g) ?? []).map((paar) => Number.parseInt(paar, 16));
    return [delen[0] ?? 0, delen[1] ?? 0, delen[2] ?? 0, delen.length === 4 ? (delen[3] ?? 255) / 255 : 1];
  }
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i.exec(css);
  if (rgb === null) return null;
  const alfa = rgb[4] === undefined ? 1 : Number.parseFloat(rgb[4]) / (rgb[4].endsWith('%') ? 100 : 1);
  return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), alfa];
}

/** Alpha after `/` in a colour function (`/ 0.5`, `/ 50%`); without alpha 1. @param {string} css */
function alfaVan(css) {
  const ruw = /\/\s*([\d.]+%?)\s*\)$/.exec(css)?.[1];
  return ruw === undefined ? 1 : Number.parseFloat(ruw) / (ruw.endsWith('%') ? 100 : 1);
}

/** `oklab(L a b [/ α])` → [L, C, H, alpha]. @param {string} css @returns {[number, number, number, number] | null} */
function leesOklab(css) {
  const delen = /^oklab\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)/.exec(css);
  if (delen === null) return null;
  const [l, a, b] = [Number(delen[1]), Number(delen[2]), Number(delen[3])];
  const tint = (Math.atan2(b, a) * 180) / Math.PI;
  return [l, Math.hypot(a, b), tint < 0 ? tint + 360 : tint, alfaVan(css)];
}

/** [L, C, H, alpha] as `oklch(L C H[ / a])` with three decimals. @param {[number, number, number, number]} lcha */
function schrijfOklch([l, c, h, alfa]) {
  const chroma = rond(c);
  const tint = chroma === 0 ? 0 : rond(h) % 360;
  const deel = alfa < 1 ? ` / ${String(rond(alfa))}` : '';
  return `oklch(${String(rond(l))} ${String(chroma)} ${String(tint)}${deel})`;
}

/**
 * A CSS colour as `oklch(L C H)` (three decimals, with alpha `/ a`). Hex, `rgb()`, `rgba()` and `oklab()` are
 * converted, `oklch()` stays. Another colour format (`color()`, `lab()`, `lch()`, `color-mix()` …) stays the raw
 * value, so that the mapping still sees it. Fully transparent (alpha 0, `transparent`) or empty is null.
 * @param {string} css
 */
export function naarOklch(css) {
  const invoer = css.trim().toLowerCase();
  if (invoer === '' || invoer === 'transparent') return null;
  const rgba = leesRgb(invoer);
  if (rgba !== null) {
    if (rgba[3] <= 0) return null;
    const [l, c, h] = oklch(rgba);
    return schrijfOklch([l, c, h, rgba[3]]);
  }
  if (alfaVan(invoer) <= 0) return null;
  const lab = leesOklab(invoer);
  if (lab !== null) return schrijfOklch(lab);
  return /^[a-z-]+\(.*\)$/.test(invoer) ? invoer : null;
}

/** `16px` → `1rem`; `0px` and `auto` do not count, and here neither does `normal` (line height `normal` stays separate). @param {string} waarde */
function naarRem(waarde) {
  if (waarde === '' || waarde === 'auto' || waarde === 'normal') return null;
  const px = /^(-?[\d.]+)px$/.exec(waarde)?.[1];
  if (px === undefined) return waarde;
  const rem = Number((Number(px) / REM).toFixed(4));
  return rem === 0 ? null : `${String(rem)}rem`;
}

/** `"Inter", sans-serif` → `Inter, sans-serif`. @param {string} familie */
const zonderAanhalingstekens = (familie) =>
  familie
    .split(',')
    .map((deel) => deel.trim().replace(/^["']|["']$/g, ''))
    .filter((deel) => deel !== '')
    .join(', ');

/** Shorthand like `16px 8px` or `8px / 4px` into separate values. @param {string | undefined} waarde */
const delen = (waarde) => (waarde ?? '').split(/[\s/]+/).filter((deel) => deel !== '');

/** Counts values and sorts descending by count, then by value. @param {(string | null)[]} lijst @returns {Telling[]} */
function tel(lijst) {
  /** @type {Map<string, number>} */
  const aantallen = new Map();
  for (const waarde of lijst) if (waarde !== null) aantallen.set(waarde, (aantallen.get(waarde) ?? 0) + 1);
  return [...aantallen]
    .map(([waarde, aantal]) => ({ waarde, aantal }))
    .sort((a, b) => b.aantal - a.aantal || (a.waarde < b.waarde ? -1 : a.waarde > b.waarde ? 1 : 0));
}

/**
 * Summarizes the computed styles of visible elements; the order of the input does not matter.
 * @param {Element[]} elementen
 */
export function vatStijlenSamen(elementen) {
  /** @param {string} sleutel */
  const kolom = (sleutel) => elementen.map((element) => element[sleutel] ?? '');
  const kleur = (/** @type {string} */ sleutel) => tel(kolom(sleutel).map(naarOklch));
  const afstanden = ['padding', 'margin', 'gap'].flatMap((sleutel) => kolom(sleutel).flatMap(delen));
  return {
    kleuren: { tekst: kleur('color'), vlak: kleur('backgroundColor'), rand: kleur('borderColor') },
    lettertypen: {
      families: tel(kolom('fontFamily').map((familie) => zonderAanhalingstekens(familie) || null)),
      maten: tel(kolom('fontSize').map(naarRem)),
      gewichten: tel(kolom('fontWeight').map((gewicht) => gewicht || null)),
      regelhoogtes: tel(kolom('lineHeight').map((hoogte) => (hoogte === 'normal' ? hoogte : naarRem(hoogte)))),
    },
    afstanden: tel(afstanden.map(naarRem)),
    radii: tel(kolom('borderRadius').flatMap(delen).map(naarRem)),
  };
}

/**
 * An output directory must be ignored by git: screenshots of references do not belong in the repo (OV-1).
 * @param {string} pad
 * @param {(pad: string) => boolean} isGenegeerd
 * @returns {{ ok: true } | Weigering}
 */
export function uitvoerToegestaan(pad, isGenegeerd) {
  return isGenegeerd(pad) ? { ok: true } : weiger(nietGenegeerd(pad));
}

/** @param {string} pad */
function gitNegeert(pad) {
  try {
    execFileSync('git', ['check-ignore', '-q', '--', pad], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** A file: URL as a local path; a host (`file://andere-host/…`) or an unreadable URL is null. @param {string} url */
function lokaalPad(url) {
  try {
    return fileURLToPath(url);
  } catch {
    return null;
  }
}

/**
 * Whether this request may pass. For a file only file: inside the file's directory, but no hidden file or folder there
 * (settings, git), for a URL only the same origin.
 * @param {string} bron absolute path to an .html file or an https URL
 * @param {string} url
 */
export function verzoekToegestaan(bron, url) {
  if (bron.startsWith('https:')) return URL.canParse(url) && new URL(url).origin === new URL(bron).origin;
  const pad = url.startsWith('file:') ? lokaalPad(url) : null;
  // Realpath on both sides: a symlink in the directory that points outside counts as outside. A file that does not
  // exist has nothing to load and is refused.
  const doel = pad === null ? null : echtPad(pad);
  if (doel === null) return false;
  const map = path.dirname(bron);
  const relatief = path.relative(echtPad(map) ?? path.resolve(map), doel);
  return !path.isAbsolute(relatief) && !relatief.split(path.sep).some((deel) => deel.startsWith('.'));
}

/** @param {string} pad @returns {string | null} */
function echtPad(pad) {
  try {
    return realpathSync(pad);
  } catch {
    return null;
  }
}

/** @typedef {{ status: number, headers: Record<string, string> }} Stap */

/**
 * Follows a redirect chain under its own control: `haal` fetches one step without following a redirect. A target that
 * `verzoekToegestaan` refuses is not fetched but logged; after 20 steps it stops (toegestaan: false) and the target
 * no longer fetched is under `geblokkeerd`. `url` is the step that gave the final response.
 * @template {Stap} T
 * @param {string} bron
 * @param {string} url
 * @param {(url: string) => Promise<T>} haal
 * @returns {Promise<{ toegestaan: boolean, antwoord?: T, url?: string, geblokkeerd: string[] }>}
 */
export async function volgRedirects(bron, url, haal) {
  let huidig = url;
  for (let stap = 0; stap < MAX_REDIRECTS; stap += 1) {
    if (!verzoekToegestaan(bron, huidig)) return { toegestaan: false, geblokkeerd: [huidig] };
    const antwoord = await haal(huidig);
    const locatie = antwoord.headers['location'];
    if (antwoord.status < 300 || antwoord.status >= 400 || locatie === undefined)
      return { toegestaan: true, antwoord, url: huidig, geblokkeerd: [] };
    huidig = URL.canParse(locatie, huidig) ? new URL(locatie, huidig).href : locatie;
  }
  return { toegestaan: false, geblokkeerd: [huidig] };
}

/**
 * The URL where the page really is: the redirect chain from the source, under its own control. `laadBron` navigates
 * there directly, so that relative URLs resolve against the right directory. A 3xx to the browser cannot work: a followed
 * redirect does not pass the route. When the chain leaves the origin or hits the limit, or the page answers with an error
 * status, an error (exit code 1): otherwise the error page would be measured as the design.
 * @param {string} bron
 * @param {(url: string) => Promise<Stap>} haal
 */
export async function startUrl(bron, haal) {
  const uitkomst = await volgRedirects(bron, bron, haal);
  const status = uitkomst.antwoord?.status ?? 0;
  if (status >= 400) throw new Error(`Source answers with status ${String(status)}: ${uitkomst.url ?? bron}`);
  if (uitkomst.toegestaan && uitkomst.url !== undefined) return uitkomst.url;
  throw new Error(`Source points outside the origin: ${uitkomst.geblokkeerd.join(', ')}`);
}

/**
 * The resolver rule for Chromium: no host at all, or for an https URL only that host. WebRTC (STUN to an
 * IP address) goes around route and resolver; without a proxy the policy rule turns UDP off for it.
 * @param {string} bron
 */
export function chromiumArgs(bron) {
  const regel = bron.startsWith('https:') ? `MAP * ~NOTFOUND, EXCLUDE ${new URL(bron).hostname}` : 'MAP * ~NOTFOUND';
  return [`--host-resolver-rules=${regel}`, '--force-webrtc-ip-handling-policy=disable_non_proxied_udp'];
}

/**
 * An https request with the whole redirect chain under its own control (Playwright does not intercept a followed redirect):
 * every step via `route.fetch` without redirect, and only the last response goes to the browser.
 * @param {import('@playwright/test').Route} route
 * @param {string} bron
 * @param {Set<string>} geblokkeerd
 */
async function haalOp(route, bron, geblokkeerd) {
  const uitkomst = await volgRedirects(bron, route.request().url(), async (url) => {
    const response = await route.fetch({ url, maxRedirects: 0 });
    return { status: response.status(), headers: response.headers(), response };
  });
  for (const url of uitkomst.geblokkeerd) geblokkeerd.add(url);
  if (!uitkomst.toegestaan || uitkomst.antwoord === undefined) return route.abort('blockedbyclient');
  return route.fulfill({ response: uitkomst.antwoord.response });
}

/**
 * Routes everything in the context of the page (so also popups and frames): allowed passes, the rest is aborted
 * and logged. A redirect step that still goes around the route is also logged.
 * @param {import('@playwright/test').BrowserContext} context
 * @param {string} bron
 * @param {{ js: boolean, geblokkeerd: Set<string> }} opties
 */
async function routeer(context, bron, { js, geblokkeerd }) {
  await context.route('**/*', async (route) => {
    const verzoek = route.request();
    const script = !js && verzoek.resourceType() === 'script';
    if (script || !verzoekToegestaan(bron, verzoek.url())) {
      geblokkeerd.add(verzoek.url());
      return route.abort('blockedbyclient');
    }
    return bron.startsWith('https:') ? haalOp(route, bron, geblokkeerd) : route.continue();
  });
  context.on('request', (verzoek) => {
    if (verzoek.redirectedFrom() !== null && !verzoekToegestaan(bron, verzoek.url())) geblokkeerd.add(verzoek.url());
  });
  await context.routeWebSocket(/.*/, (socket) => {
    geblokkeerd.add(socket.url());
    return socket.close();
  });
}

/**
 * Loads the source in an existing page. JavaScript and service workers are context options (`javaScriptEnabled`,
 * `serviceWorkers: 'block'`); without `js` script files are aborted too. Every aborted request is in
 * `geblokkeerd`. That list is live: read it only after `meetPagina`, because another width can trigger new requests.
 * @param {import('@playwright/test').Page} page
 * @param {string} bron absolute path to an .html file or an https URL
 * @param {{ js: boolean }} opties
 * @returns {Promise<{ readonly geblokkeerd: string[] }>}
 */
export async function laadBron(page, bron, { js }) {
  /** @type {Set<string>} */
  const geblokkeerd = new Set();
  const context = page.context();
  await routeer(context, bron, { js, geblokkeerd });
  const haal = async (/** @type {string} */ url) => {
    const response = await context.request.fetch(url, { maxRedirects: 0 });
    return { status: response.status(), headers: response.headers() };
  };
  const start = bron.startsWith('https:') ? await startUrl(bron, haal) : pathToFileURL(bron).href;
  await page.goto(start, { waitUntil: 'load' });
  return {
    get geblokkeerd() {
      return [...geblokkeerd].sort();
    },
  };
}

// Runs in the browser (as text, because the node tsconfig knows no DOM): computed styles of visible elements.
// Visible: not `display: none`, not `visibility: hidden`, no `opacity: 0` (also not via an ancestor) and with
// width. A border only counts when it has width (the first side top, right, bottom, left); otherwise
// currentColor would count every text colour as a border colour.
const ELEMENTEN_IN_BROWSER = `[...document.querySelectorAll('body, body *')]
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
export async function meetPagina(page) {
  /** @type {Record<string, Buffer>} */
  const screenshots = {};
  /** @type {Element[]} */
  const elementen = [];
  for (const breedte of BREEDTES) {
    await page.setViewportSize({ width: breedte, height: HOOGTE });
    screenshots[String(breedte)] = await page.screenshot({ fullPage: true });
    await page.waitForTimeout(RUST_MS);
    /** @type {Element[]} */
    const gemeten = await page.evaluate(ELEMENTEN_IN_BROWSER);
    elementen.push(...gemeten);
  }
  return { screenshots, stijlen: { breedtes: BREEDTES, ...vatStijlenSamen(elementen) } };
}

/**
 * @param {import('@playwright/test').Browser} browser
 * @param {Opties} opties
 */
async function meetEnSchrijf(browser, { bron, js, uit }) {
  const context = await browser.newContext({
    javaScriptEnabled: js,
    serviceWorkers: 'block',
    viewport: { width: BREEDTES[0] ?? 375, height: HOOGTE },
  });
  const page = await context.newPage();
  const geladen = await laadBron(page, bron, { js });
  const { screenshots, stijlen } = await meetPagina(page);
  // Only after both widths: requests that arise only at 1280 px are in it too.
  const { geblokkeerd } = geladen;
  mkdirSync(uit, { recursive: true });
  for (const [breedte, png] of Object.entries(screenshots)) writeFileSync(path.join(uit, `${breedte}.png`), png);
  const json = { bron, gemeten: new Date().toISOString(), ...stijlen, geblokkeerd };
  writeFileSync(path.join(uit, 'stijlen.json'), `${JSON.stringify(json, null, 2)}\n`);
}

/**
 * The CLI as a function, with the browser and git injected for tests; returns the exit code.
 * @param {string[]} argv
 * @param {{ launcher: { launch(opties: { args: string[] }): Promise<import('@playwright/test').Browser> }, isGenegeerd: (pad: string) => boolean, meld: (regel: string) => void }} deps
 */
export async function voerUit(argv, { launcher, isGenegeerd, meld }) {
  const gelezen = parseArgs(argv);
  const toegestaan = gelezen.ok ? uitvoerToegestaan(gelezen.opties.uit, isGenegeerd) : gelezen;
  if (!toegestaan.ok) {
    meld(toegestaan.melding);
    return toegestaan.code;
  }
  if (!gelezen.ok) return 2;
  const { opties } = gelezen;
  if (!opties.bron.startsWith('https:') && !existsSync(opties.bron)) {
    meld(ALLEEN_HTML);
    return 2;
  }
  /** @type {import('@playwright/test').Browser} */
  let browser;
  try {
    browser = await launcher.launch({ args: chromiumArgs(opties.bron) });
  } catch {
    meld(GEEN_CHROMIUM);
    return 3;
  }
  try {
    await meetEnSchrijf(browser, opties);
  } catch (fout) {
    meld(`Measuring failed: ${(fout instanceof Error ? fout.message : String(fout)).split('\n')[0] ?? ''}`);
    return 1;
  } finally {
    await browser.close();
  }
  meld(`✓ ${path.join(opties.uit, '375.png')}, 1280.png and stijlen.json`);
  return 0;
}

if (import.meta.main) {
  process.exitCode = await voerUit(process.argv.slice(2), {
    // Lazy: without Playwright browsers (agent sandbox) only this step fails, with exit code 3.
    launcher: { launch: async (opties) => (await import('@playwright/test')).chromium.launch(opties) },
    isGenegeerd: gitNegeert,
    meld: (regel) => {
      console.error(regel);
    },
  });
}
