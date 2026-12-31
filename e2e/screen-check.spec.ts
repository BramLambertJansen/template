import { expect, test, type BrowserContext, type Locator, type Page, type TestInfo } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { openScreen, type Screens } from './support/open-screen.ts';
import { checkScreen, inspectScreen } from './support/screen-check.ts';

// Spec screen-check (factory only, not in the starter): each fault is planted on a small page, and beside it stands the
// nearest page that is right. No stack. Pages are tiny, because every call looks at them sixteen times.
test.describe.configure({ mode: 'parallel' });

const ROOT = path.join(import.meta.dirname, '..');

// Controls take the font of the page, or their text would not grow; buttons are 44 px unless a case says otherwise.
const BASE_CSS = [
  'body{margin:0;background:#fff;color:#000;font-family:sans-serif}',
  'h1{margin:0;font-size:2rem;line-height:1.2} p{margin:0 0 8px}',
  'button,input,select,textarea{font:inherit}',
  'button{min-width:44px;min-height:44px}',
  'html[data-theme=dark] body{background:#000;color:#fff}',
  'html[data-theme=dark] a{color:#9cf}',
].join('\n');

function html(body: string, css = ''): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Sample</title><style>${BASE_CSS}\n${css}</style></head><body><main><h1>Screen</h1>${body}</main></body></html>`;
}

// ---- reading the outcome --------------------------------------------------------------------------------------------

/** The lines of the one error, or none when the check passed. Any other error is thrown on. */
async function faults(shows: Locator, info: TestInfo, name = 'sample'): Promise<string[]> {
  try {
    await inspectScreen({ name, shows, folder: info.outputPath(name) });
    return [];
  } catch (error) {
    return faultLines(error, name);
  }
}

function faultLines(error: unknown, name: string): string[] {
  const message = error instanceof Error ? error.message : String(error);
  const header = new RegExp(`^screen-check: ${name} has (\\d+) faults\\n`).exec(message);
  if (header === null) throw error;
  const lines = message.slice(header[0].length).trimEnd().split('\n');
  expect(lines, 'the header counts the lines below it').toHaveLength(Number(header[1]));
  return lines;
}

async function faultsOf(page: Page, info: TestInfo, content: string): Promise<string[]> {
  await page.setContent(content);
  return faults(page.locator('h1'), info);
}

const ofKind = (lines: readonly string[], kind: string): string[] =>
  lines.filter((line) => line.startsWith(`- ${kind}: `));

/** An element in a line, by its id, and not as the start of a longer id. */
const naming = (lines: readonly string[], id: string): string[] =>
  lines.filter((line) => new RegExp(`${id}(?![\\w-])`).test(line));

/** The combinations between the last brackets of the lines, without doubles. */
const places = (lines: readonly string[]): string[] => [
  ...new Set(lines.flatMap((line) => (/\(([^()]*)\)$/.exec(line)?.[1] ?? '').split('; '))),
];

const widthsOf = (lines: readonly string[]): string[] =>
  [...new Set(places(lines).map((place) => place.split(' px')[0] ?? ''))].sort((a, b) => Number(a) - Number(b));

// ---- pictures -------------------------------------------------------------------------------------------------------

const PICTURES = ['1280-dark.png', '1280-light.png', '375-dark.png', '375-light.png', 'overview.png'];

/** The pictures somewhere under `folder`, by file name. */
function pictures(folder: string): Map<string, string> {
  if (!existsSync(folder)) return new Map();
  const files = readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.png'));
  return new Map(files.map((file) => [path.basename(file), path.join(folder, file)]));
}

function picture(folder: string, name: string): Buffer {
  const file = pictures(folder).get(name);
  if (file === undefined) throw new Error(`no ${name} under ${folder}`);
  return readFileSync(file);
}

// Width and height from the IHDR chunk of a PNG (bytes 16 to 23, big-endian).
function size(file: Buffer): { width: number; height: number } {
  expect(file.subarray(1, 4).toString('ascii'), 'PNG signature').toBe('PNG');
  return { width: file.readUInt32BE(16), height: file.readUInt32BE(20) };
}

/** Runs `script` in a browser with the picture drawn on a canvas; `at(x, y)` there gives 'r,g,b'. */
async function readPicture<T>(context: BrowserContext, file: Buffer, script: string): Promise<T> {
  const viewer = await context.newPage();
  const source = `data:image/png;base64,${file.toString('base64')}`;
  try {
    return await viewer.evaluate<T>(`(async () => {
      const image = new Image();
      image.src = ${JSON.stringify(source)};
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const g = canvas.getContext('2d', { willReadFrequently: true });
      g.drawImage(image, 0, 0);
      const at = (x, y) => Array.from(g.getImageData(x, y, 1, 1).data.slice(0, 3)).join(',');
      ${script}
    })()`);
  } finally {
    await viewer.close();
  }
}

// ---- AC-1 -----------------------------------------------------------------------------------------------------------

const CLEAN = html(
  '<p>Nothing is wrong here.</p><button>Save</button><p><label for="n">Name</label><br><input id="n" style="width:150px;height:44px"></p>',
);

const bodyFontSize = (page: Page): Promise<string> => page.evaluate<string>('getComputedStyle(document.body).fontSize');

test.describe('a page without faults', () => {
  test.use({ viewport: { width: 800, height: 700 } });

  test('screen-check/AC-1 ontwerp-overnemen/AC-13: checkScreen passes, writes the five pictures and puts the page back', async ({
    page,
  }, testInfo) => {
    await page.setContent(CLEAN);
    await page.evaluate("document.documentElement.setAttribute('data-theme', 'dark')");
    const before = await bodyFontSize(page);
    const limit = testInfo.timeout;
    const folder = path.join(testInfo.project.outputDir, 'screens', 'screen-check-ac1');

    try {
      await checkScreen('screen-check-ac1', page.locator('h1'));

      expect(testInfo.timeout, 'checkScreen gives 90 seconds extra').toBe(limit + 90_000);
      expect(readdirSync(folder).sort()).toStrictEqual(PICTURES);
      expect(size(picture(folder, '375-light.png')).width).toBe(375);
      expect(size(picture(folder, '375-dark.png')).width).toBe(375);
      expect(size(picture(folder, '1280-light.png')).width).toBe(1280);
      expect(size(picture(folder, '1280-dark.png')).width).toBe(1280);
      expect(picture(folder, '375-light.png').equals(picture(folder, '375-dark.png'))).toBe(false);
      expect(picture(folder, '1280-light.png').equals(picture(folder, '1280-dark.png'))).toBe(false);
      expect(page.viewportSize()).toStrictEqual({ width: 800, height: 700 });
      expect(await page.evaluate<string>("document.documentElement.getAttribute('data-theme')")).toBe('dark');
      expect(await bodyFontSize(page)).toBe(before);
    } finally {
      // Out of the folder that CI uploads: these are not pictures of a screen.
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

// ---- AC-2 to AC-7: layout -------------------------------------------------------------------------------------------

for (const { width, wide, out } of [
  { width: 320, wide: 340, out: 20 },
  { width: 375, wide: 400, out: 25 },
  { width: 768, wide: 800, out: 32 },
  { width: 1280, wide: 1300, out: 20 },
]) {
  test(`screen-check/AC-2: too wide only at ${String(width)} px`, async ({ page }, testInfo) => {
    const content = html(
      '<button id="wide" style="display:block">Wide button</button>',
      `@media (width: ${String(width)}px) { #wide { width: ${String(wide)}px } }`,
    );

    const lines = ofKind(await faultsOf(page, testInfo, content), 'sideways scrolling');

    const named = naming(lines, 'wide');
    expect(named.join('\n')).toContain(`sticks out ${String(out)} px (`);
    expect(widthsOf(lines)).toStrictEqual([String(width)]);
    expect(places(lines)).toContain(`${String(width)} px`);
  });
}

test('screen-check/AC-2: a wide table in its own scroll frame passes', async ({ page }, testInfo) => {
  const content = html(
    '<div style="overflow-x:auto" tabindex="0" role="region" aria-label="Table"><table style="width:900px"><tr><th>Name</th><th>Total</th></tr><tr><td>Anna</td><td>3</td></tr></table></div>',
  );

  expect(await faultsOf(page, testInfo, content)).toStrictEqual([]);
});

const wideButton = '<button id="wide" style="display:block;width:600px">Wide button</button>';

test('screen-check/AC-2: a wide button in a main or a box that was only asked to scroll down is named', async ({
  page,
}, testInfo) => {
  const content = html(
    `<div style="overflow-y:auto;max-height:400px">${wideButton.replace('"wide"', '"in-box"')}</div>${wideButton.replace('"wide"', '"in-main"')}`,
    'main { overflow-y: auto; height: 600px }',
  );

  const lines = ofKind(await faultsOf(page, testInfo, content), 'sideways scrolling');

  expect(widthsOf(naming(lines, 'in-box'))).toStrictEqual(['320', '375']);
  expect(widthsOf(naming(lines, 'in-main'))).toStrictEqual(['320', '375']);
});

test('screen-check/AC-2: a main that scrolls both ways excuses nothing', async ({ page }, testInfo) => {
  const content = html(wideButton, 'main { overflow: auto; height: 600px }');

  const lines = ofKind(await faultsOf(page, testInfo, content), 'sideways scrolling');

  expect(naming(lines, 'wide')).toHaveLength(1);
});

test('screen-check/AC-2: a wide button in a modal dialog is named, and the dialog that scrolls sideways', async ({
  page,
}, testInfo) => {
  await page.setContent(
    html(
      `<dialog id="box" aria-label="Box">${wideButton}</dialog><script>document.getElementById('box').showModal()</script>`,
    ),
  );

  const lines = ofKind(await faults(page.getByRole('dialog'), testInfo), 'sideways scrolling');

  expect(widthsOf(naming(lines, 'wide'))).toContain('320');
  expect(lines.filter((line) => line.startsWith('- sideways scrolling: the dialog sticks out '))).toHaveLength(1);
});

test('screen-check/AC-2: a scroll frame that itself sticks out of the screen excuses nothing', async ({
  page,
}, testInfo) => {
  const content = html(
    '<div style="overflow-x:auto;width:600px" tabindex="0" role="region" aria-label="Frame"><button id="far" style="display:block;margin-left:290px;width:100px">Far</button></div>',
  );

  const lines = ofKind(await faultsOf(page, testInfo, content), 'sideways scrolling');

  expect(widthsOf(naming(lines, 'far'))).toStrictEqual(['320', '375']);
});

test('screen-check/AC-2: a block without control or text is named as the widest on the page line', async ({
  page,
}, testInfo) => {
  const content = html('<div><div id="banner" style="width:500px;height:20px;background:#ccc"></div></div>');

  const lines = ofKind(await faultsOf(page, testInfo, content), 'sideways scrolling');

  expect(lines).toHaveLength(1);
  expect(lines[0]).toContain('- sideways scrolling: the page sticks out 180 px, widest: div#banner (');
});

test('screen-check/AC-2: the widest in a dialog in the middle of the screen is named', async ({ page }, testInfo) => {
  await page.setContent(
    html(
      '<dialog id="box" aria-label="Box" style="width:200px;padding:0;border:0"><div id="banner"></div>Text</dialog><script>document.getElementById(\'box\').showModal()</script>',
      '#banner { height: 20px } @media (min-width: 1000px) { #banner { width: 300px } }',
    ),
  );

  const lines = ofKind(await faults(page.getByRole('dialog'), testInfo), 'sideways scrolling');

  expect(lines).toHaveLength(1);
  expect(lines[0]).toContain('the dialog sticks out 100 px, widest: div#banner (1280 px');
});

test('screen-check/AC-2: a block that only fills the screen is not named as the widest', async ({ page }, testInfo) => {
  const content = html(
    '<div id="full"></div>',
    'body, main { margin: 0; padding: 0 } #full { position: relative; height: 20px } #full::after { content: ""; position: absolute; left: 0; width: 1500px; height: 20px }',
  );

  const lines = ofKind(await faultsOf(page, testInfo, content), 'sideways scrolling');

  expect(lines).toHaveLength(1);
  expect(lines[0]).toContain('- sideways scrolling: the page sticks out 1180 px (');
});

test('screen-check/AC-3: a button past the side inside overflow hidden or clip is named', async ({
  page,
}, testInfo) => {
  const button = (id: string) =>
    `<button id="${id}" style="display:block;width:60px;margin-left:calc(100% - 30px)">Go</button>`;
  const content = html(
    `<div style="overflow-x:hidden">${button('in-hidden')}</div><div style="overflow-x:clip">${button('in-clip')}</div>`,
  );
  await page.setContent(content);
  await page.setViewportSize({ width: 320, height: 900 });
  expect(await page.evaluate<number>('document.documentElement.scrollWidth'), 'the page does not scroll').toBe(320);

  const lines = ofKind(await faults(page.locator('h1'), testInfo), 'sideways scrolling');

  expect(naming(lines, 'in-hidden').join('\n')).toContain('sticks out 30 px (');
  expect(naming(lines, 'in-clip').join('\n')).toContain('sticks out 30 px (');
});

test('screen-check/AC-3: a long text inside a box with an ellipsis at the side of the screen passes', async ({
  page,
}, testInfo) => {
  const content = html(
    `<div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><span>${'A very long title of a file '.repeat(8)}</span></div>`,
  );

  expect(await faultsOf(page, testInfo, content)).toStrictEqual([]);
});

test('screen-check/AC-4: a row that is too wide only with large text says text 200 % and no other combination', async ({
  page,
}, testInfo) => {
  const content = html('<button id="row" style="display:block;width:15rem">Row</button>');

  const lines = ofKind(await faultsOf(page, testInfo, content), 'sideways scrolling');

  expect(naming(lines, 'row')).not.toStrictEqual([]);
  expect(places(lines).sort()).toStrictEqual(['320 px, text 200 %', '375 px, text 200 %']);
});

// The two columns are too narrow for text at 200 %.
const columns = (from: string) =>
  html(
    '<div class="columns"><div class="column">Account settings and more</div><div class="column">Files and their owners</div></div>',
    `@media (min-width: ${from}) { .columns { display: flex; width: 700px } .column { width: 330px; overflow: hidden; white-space: nowrap } }`,
  );

test('screen-check/AC-5: a layout from 48rem passes, because large text shows the small layout there', async ({
  page,
}, testInfo) => {
  expect(await faultsOf(page, testInfo, columns('48rem'))).toStrictEqual([]);
});

test('screen-check/AC-5: the same layout from 768px is cut off with large text', async ({ page }, testInfo) => {
  const lines = ofKind(await faultsOf(page, testInfo, columns('768px')), 'text cut off');

  expect(places(lines)).toContain('768 px, text 200 %');
  expect(places(lines).filter((place) => !place.endsWith(', text 200 %'))).toStrictEqual([]);
});

test('screen-check/AC-6: text in pixels on the element, or only from 40rem on, does not grow', async ({
  page,
}, testInfo) => {
  const content = html(
    '<p id="pixels" style="font-size:16px">In pixels</p><p id="from-forty">From forty</p>',
    '@media (min-width: 40rem) { #from-forty { font-size: 20px } }',
  );

  const lines = ofKind(await faultsOf(page, testInfo, content), 'text does not grow');

  expect(naming(lines, 'pixels').join('\n')).toContain(' stays 16 px (');
  // From 40rem on only: with large text that is 1280 px.
  expect(naming(lines, 'from-forty').join('\n')).toContain(' stays 20 px (');
  expect(widthsOf(naming(lines, 'from-forty'))).toStrictEqual(['1280']);
});

test('screen-check/AC-6: text in pixels through html does not grow', async ({ page }, testInfo) => {
  const content = html('<p id="inherits">Inherits</p>', 'html { font-size: 16px }');

  const lines = ofKind(await faultsOf(page, testInfo, content), 'text does not grow');

  expect(naming(lines, 'inherits').join('\n')).toContain(' stays 16 px (');
});

test('screen-check/AC-6: a heading of 1.5rem that is larger from 40rem on passes', async ({ page }, testInfo) => {
  const content = html(
    '<h2 class="some">One</h2><h2 class="more">Two</h2>',
    'h2 { font-size: 1.5rem } @media (min-width: 40rem) { h2.some { font-size: 2.25rem } h2.more { font-size: 3rem } }',
  );

  expect(await faultsOf(page, testInfo, content)).toStrictEqual([]);
});

test('screen-check/AC-7: text in a box that hides the rest is named', async ({ page }, testInfo) => {
  const content = html(
    '<div id="low-box" style="height:24px;overflow:hidden">Short</div>' +
      '<div id="narrow-box" style="width:60px;overflow:hidden;white-space:nowrap">Much too long for its box</div>',
  );

  const lines = ofKind(await faultsOf(page, testInfo, content), 'text cut off');

  expect(naming(lines, 'low-box')).toHaveLength(1);
  expect(
    places(naming(lines, 'low-box')).filter((place) => !place.endsWith(', text 200 %')),
    'it fits at normal text',
  ).toStrictEqual([]);
  expect(places(naming(lines, 'narrow-box'))).toContain('320 px');
});

test('screen-check/AC-7: an ellipsis, a line clamp, reader text, long values and a tight heading pass', async ({
  page,
}, testInfo) => {
  const long = 'a value that is much longer than the field it stands in';
  const content = html(
    [
      `<div style="width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${long}</div>`,
      `<div style="width:150px;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2">${long} ${long}</div>`,
      '<span style="position:absolute;width:1px;height:1px;overflow:hidden;white-space:nowrap">Only for screen readers</span>',
      `<p><input aria-label="Long" style="width:150px;height:44px" value="${long}"></p>`,
      `<p><textarea aria-label="Longer" style="width:150px;height:44px">${long} ${long}</textarea></p>`,
      '<div style="overflow:hidden"><h2 style="margin:0;line-height:1">Typing jig</h2></div>',
    ].join(''),
  );

  expect(await faultsOf(page, testInfo, content)).toStrictEqual([]);
});

// ---- AC-8 and AC-9: axe ---------------------------------------------------------------------------------------------

const WIDTHS = [320, 375, 768, 1280];

for (const { theme, light, dark, expected } of [
  { theme: 'light', light: '#999', dark: '#fff', expected: WIDTHS.map((width) => `${String(width)} px`) },
  { theme: 'dark', light: '#000', dark: '#444', expected: WIDTHS.map((width) => `${String(width)} px, dark`) },
]) {
  test(`screen-check/AC-8: a contrast too low only in ${theme} gives the rule and that theme alone`, async ({
    page,
  }, testInfo) => {
    const content = html(
      '<p id="faint">Faint text</p>',
      `#faint { color: ${light} } html[data-theme=dark] #faint { color: ${dark} }`,
    );

    const lines = ofKind(await faultsOf(page, testInfo, content), 'axe');

    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('- axe: color-contrast: #faint (');
    const found = places(lines);
    if (theme === 'dark') expect(found.sort()).toStrictEqual([...expected].sort());
    else {
      expect(found).toHaveLength(4);
      expect(found.filter((place) => place.includes('dark'))).toStrictEqual([]);
      expect(widthsOf(lines)).toStrictEqual(WIDTHS.map(String));
    }
  });
}

test('screen-check/AC-9: a button without a name gives the axe rule and the element', async ({ page }, testInfo) => {
  const content = html('<button id="nameless"></button><button id="named">Named</button>');

  const lines = ofKind(await faultsOf(page, testInfo, content), 'axe');

  expect(lines).toHaveLength(1);
  expect(lines[0]).toContain('- axe: button-name: #nameless (');
});

// ---- AC-10 and AC-11: targets ---------------------------------------------------------------------------------------

type Kind = readonly [name: string, make: (attributes: string) => string];

const role = (name: string): Kind => [`role-${name}`, (a) => `<div role="${name}" ${a}></div>`];

const KINDS: readonly Kind[] = [
  ['a', (a) => `<a href="#x" ${a}></a>`],
  ['button', (a) => `<button ${a}></button>`],
  ['input', (a) => `<input ${a}>`],
  ['select', (a) => `<select ${a}><option>x</option></select>`],
  ['textarea', (a) => `<textarea ${a}></textarea>`],
  ['summary', (a) => `<details><summary ${a}></summary>More</details>`],
  ['tabindex', (a) => `<div tabindex="0" ${a}></div>`],
  ...[
    'button',
    'link',
    'checkbox',
    'radio',
    'switch',
    'tab',
    'menuitem',
    'menuitemcheckbox',
    'menuitemradio',
    'option',
    'combobox',
    'slider',
    'spinbutton',
    'textbox',
    'searchbox',
  ].map(role),
];

const BOX = 'appearance:none;display:block;box-sizing:border-box;min-width:0;min-height:0;padding:0;border:0;margin:0';

const boxed = (kind: Kind, id: string, { width = 43, height = 44, extra = '' } = {}): string =>
  kind[1](
    `id="${id}" aria-label="${id}" ${extra} style="${BOX};margin-bottom:8px;background:#888;width:${String(width)}px;height:${String(height)}px"`,
  );

const BUTTON: Kind = ['button', (a) => `<button ${a}></button>`];

test('screen-check/AC-10: every kind of control under 44 px is named with its size, and 44 px passes', async ({
  page,
}, testInfo) => {
  expect(KINDS).toHaveLength(22);
  const content = html(
    [
      ...KINDS.map((kind) => boxed(kind, `low-${kind[0]}`) + boxed(kind, `fine-${kind[0]}`, { width: 44 })),
      boxed(BUTTON, 'flat-button', { width: 44, height: 43 }),
      boxed(BUTTON, 'off-button', { extra: 'disabled' }),
      boxed(BUTTON, 'almost-button', { width: 43.6 }),
      boxed(BUTTON, 'half-button', { width: 43.5 }),
      // Not controls.
      `<div tabindex="0" role="region" aria-label="Frame" id="frame" style="width:43px;height:44px"></div>`,
      '<input type="hidden" id="unseen">',
    ].join(''),
  );

  const lines = ofKind(await faultsOf(page, testInfo, content), 'target under 44 px');

  for (const id of [...KINDS.map((kind) => `low-${kind[0]}`), 'off-button']) {
    expect(naming(lines, id), id).toHaveLength(1);
    expect(naming(lines, id)[0], id).toContain(' is 43 x 44 (');
  }
  expect(naming(lines, 'flat-button')[0]).toContain(' is 44 x 43 (');
  // Exactly those: 22 kinds, the flat one and the disabled one.
  expect(lines).toHaveLength(24);
});

test('screen-check/AC-10: a small checkbox whose label makes it 44 px passes', async ({ page }, testInfo) => {
  const content = html(
    '<label style="display:flex;width:44px;height:44px"><input type="checkbox" style="width:13px;height:13px;margin:0">On</label>',
  );

  expect(await faultsOf(page, testInfo, content)).toStrictEqual([]);
});

test('screen-check/AC-10: an invisible field with a small visible label is refused', async ({ page }, testInfo) => {
  const field = (id: string, width: number) =>
    `<input type="checkbox" id="${id}" style="position:absolute;opacity:0;width:13px;height:13px"><label id="${id}-label" for="${id}" style="display:block;margin-bottom:8px;width:${String(width)}px;height:44px;background:#ddd;color:#000">On</label>`;
  const content = html(field('small-switch', 43) + field('wide-switch', 44));

  const lines = ofKind(await faultsOf(page, testInfo, content), 'target under 44 px');

  expect(lines).toHaveLength(1);
  expect(lines[0]).toMatch(/small-switch(-label)?(?![\w-])/);
  expect(lines[0]).toContain(' is 43 x 44 (');
});

test('screen-check/AC-11: a small link in a sentence passes, the same link alone or as a block does not', async ({
  page,
}, testInfo) => {
  const content = html(
    '<p>Read the <a id="in-sentence" href="#a">terms</a> before you go on.</p>' +
      '<p style="margin:40px 0"><a id="alone" href="#b">terms</a></p>' +
      '<p>Read the <a id="as-block" href="#c" style="display:inline-block">terms</a> before you go on.</p>',
  );

  const lines = ofKind(await faultsOf(page, testInfo, content), 'target under 44 px');

  expect(naming(lines, 'alone')).not.toStrictEqual([]);
  expect(naming(lines, 'as-block')).not.toStrictEqual([]);
  // No line about the link in the middle of the sentence. A link may have one line per size it has.
  expect(lines.filter((line) => !/alone|as-block/.test(line))).toStrictEqual([]);
});

// ---- AC-12 to AC-16: what lies over what ----------------------------------------------------------------------------

const BAR = 'left:0;right:0;height:120px;background:#ddd;color:#000';
const fixedBar = (id: string, edge: 'top' | 'bottom') =>
  `<div id="${id}" style="position:fixed;${edge}:0;${BAR}">Menu</div>`;

const ends = (first: string, last: string) =>
  `<p id="first-text">First line</p><button id="first-control">First</button>${first}<div style="height:1500px"></div>${last}<p id="last-text">Last line</p><button id="last-control" style="display:block">Last</button>`;

// Under a bottom bar until the user scrolls: the screen is 900 high.
const FURTHER = '<button id="further" style="position:absolute;top:830px;left:200px">Further</button>';

function expectHidden(lines: readonly string[]): void {
  for (const [id, bar] of [
    ['first-text', 'top-bar'],
    ['first-control', 'top-bar'],
    ['last-text', 'bottom-bar'],
    ['last-control', 'bottom-bar'],
  ] as const) {
    const line = naming(lines, id).join('\n');
    expect(line, id).toContain(' lies under ');
    expect(line, id).toContain(bar);
  }
}

test('screen-check/AC-12: a fixed bar without room hides the first and the last control and text', async ({
  page,
}, testInfo) => {
  const content = html(ends('', '') + fixedBar('top-bar', 'top') + fixedBar('bottom-bar', 'bottom'));

  expectHidden(ofKind(await faultsOf(page, testInfo, content), 'hidden'));
});

test('screen-check/AC-12: with room for the fixed bars there is nothing hidden', async ({ page }, testInfo) => {
  const content = html(
    ends('', '') + FURTHER + fixedBar('top-bar', 'top') + fixedBar('bottom-bar', 'bottom'),
    'html { scroll-padding: 130px 0 } body { padding: 130px 0 }',
  );

  expect(await faultsOf(page, testInfo, content)).toStrictEqual([]);
});

const sticky = (id: string, edge: 'top' | 'bottom', margin: string) =>
  `<div id="${id}" style="position:sticky;${edge}:0;${BAR};${margin}">Menu</div>`;

test('screen-check/AC-12: a sticky bar that lies over the page hides what is under it', async ({ page }, testInfo) => {
  const body = ends('', '') + sticky('bottom-bar', 'bottom', 'margin-top:-120px');
  const content = html(body).replace('<main>', `<main>${sticky('top-bar', 'top', 'margin-bottom:-120px')}`);

  expectHidden(ofKind(await faultsOf(page, testInfo, content), 'hidden'));
});

test('screen-check/AC-12: a sticky bar with a place of its own hides nothing', async ({ page }, testInfo) => {
  const body = ends('', '') + FURTHER + sticky('bottom-bar', 'bottom', 'margin-top:8px');
  const content = html(body, 'html { scroll-padding: 130px 0 }').replace(
    '<main>',
    `<main>${sticky('top-bar', 'top', 'margin-bottom:8px')}`,
  );

  expect(await faultsOf(page, testInfo, content)).toStrictEqual([]);
});

const roomWithoutScrollPadding = (css = '') =>
  html(
    '<div style="height:1000px"></div><button id="middle">Middle</button> <button id="off" disabled>Off</button><div style="height:1000px"></div>' +
      fixedBar('top-bar', 'top') +
      fixedBar('bottom-bar', 'bottom'),
    `body { padding: 130px 0 } ${css}`,
  );

test('screen-check/AC-13: fixed bars with room but no scroll-padding hide the focus', async ({ page }, testInfo) => {
  const all = await faultsOf(page, testInfo, roomWithoutScrollPadding());

  expect(ofKind(all, 'hidden')).toStrictEqual([]);
  const lines = ofKind(all, 'focus hidden');
  const middle = naming(lines, 'middle').join('\n');
  expect(middle).toContain(' stays under ');
  expect(middle).toContain('top-bar');
  expect(middle).toContain('bottom-bar');
  expect(naming(lines, 'off'), 'a disabled control gets no focus').toStrictEqual([]);
  expect(places(lines).sort(), 'every width, with normal and large text').toStrictEqual(
    WIDTHS.flatMap((width) => [`${String(width)} px`, `${String(width)} px, text 200 %`]).sort(),
  );
  expect(all.join('\n'), 'one element is not counted twice').not.toContain('elements)');
});

test('screen-check/AC-13: a control with a tab stop that does not take the focus is named', async ({
  page,
}, testInfo) => {
  const content = html(
    '<button id="lost" onfocus="this.blur()">Lost</button> <button tabindex="-1">No tab stop</button> <button onfocus="document.getElementById(\'next\').focus()">Passes on</button> <button id="next">Next</button>',
  );

  const lines = await faultsOf(page, testInfo, content);

  expect(lines).toHaveLength(1);
  expect(lines[0]).toContain('- focus not taken: button#lost "Lost" does not take the focus (');
});

test('screen-check/AC-13: a button that is disabled when another field is left passes', async ({ page }, testInfo) => {
  const content = html(
    '<input id="name" aria-label="Name" style="width:150px;height:44px" onblur="document.getElementById(\'save\').disabled = true"> <button id="save">Save</button>',
  );

  expect(await faultsOf(page, testInfo, content)).toStrictEqual([]);
});

test('screen-check/AC-12: a cell stops clear of a sticky last column', async ({ page }, testInfo) => {
  const cell = (tag: string, text: string) => `<${tag}>${text}</${tag}>`;
  const row = (tag: string) =>
    `<tr>${['A', 'B', 'C', 'D', 'E', 'F'].map((text) => cell(tag, `${text}${text}`)).join('')}</tr>`;
  const content = html(
    `<div style="overflow-x:auto" tabindex="0" role="region" aria-label="Table"><table>${row('th')}${row('td')}</table></div>`,
    'table { width:900px; table-layout:fixed; border-collapse:collapse } th,td { width:150px; padding:0; text-align:right } th:last-child,td:last-child { position:sticky; right:0; width:100px; background:#eee; color:#000 }',
  );

  expect(await faultsOf(page, testInfo, content)).toStrictEqual([]);
});

test('screen-check/AC-12: a text taller than the frame that scrolls the page is judged in view', async ({
  page,
}, testInfo) => {
  // Centred in the frame of 700 px, the first line of this block of 1000 px lands under the bar at the top.
  const content = html(
    `<div id="top-bar" style="position:fixed;top:0;left:0;right:0;height:100px;background:#ddd;color:#000">Menu</div><div style="position:absolute;top:200px;bottom:0;left:0;right:0;overflow:auto" tabindex="0" role="region" aria-label="Page"><div style="height:800px"></div><p style="height:1000px">A tall block</p><div style="height:800px"></div></div>`,
    'body { padding-top:100px }',
  );

  expect(await faultsOf(page, testInfo, content)).toStrictEqual([]);
});

test('screen-check/AC-13: with scroll-padding the same page passes', async ({ page }, testInfo) => {
  const content = roomWithoutScrollPadding('html { scroll-padding: 130px 0 }');

  expect(await faultsOf(page, testInfo, content)).toStrictEqual([]);
});

const wrapper = (inside: string) =>
  `<div style="position:fixed;top:0;left:0;right:0;bottom:0;pointer-events:none">${inside}</div>`;

test('screen-check/AC-14: an empty fixed wrapper that lets clicks through hides nothing', async ({
  page,
}, testInfo) => {
  const content = html(`<p id="under">Under the wrapper</p>${wrapper('')}`);

  expect(await faultsOf(page, testInfo, content)).toStrictEqual([]);
});

test('screen-check/AC-14: a card in that wrapper that takes clicks hides the text under it', async ({
  page,
}, testInfo) => {
  const card = '<div id="card" style="pointer-events:auto;height:200px;background:#eee;color:#000">Card</div>';
  const content = html(`<p id="under">Under the card</p>${wrapper(card)}`);

  const lines = ofKind(await faultsOf(page, testInfo, content), 'hidden');

  const under = naming(lines, 'under').join('\n');
  expect(under).toContain(' lies under ');
  expect(under).toContain('card');
});

test('screen-check/AC-15: with a modal dialog open only what is inside it counts', async ({ page }, testInfo) => {
  const small = (id: string, text: string) =>
    `<button id="${id}" style="min-width:0;min-height:0;width:30px;height:30px;padding:0">${text}</button>`;
  await page.setContent(
    html(
      `${small('behind', 'B')}<dialog id="box" aria-label="Box">${small('inside', 'I')} <button>Close</button></dialog><script>document.getElementById('box').showModal()</script>`,
    ),
  );

  const lines = await faults(page.getByRole('dialog'), testInfo);

  expect(naming(ofKind(lines, 'target under 44 px'), 'inside')).toHaveLength(1);
  expect(naming(lines, 'behind')).toStrictEqual([]);
  expect(ofKind(lines, 'target under 44 px')).toHaveLength(1);
  expect(ofKind(lines, 'hidden')).toStrictEqual([]);
  expect(ofKind(lines, 'focus hidden')).toStrictEqual([]);
});

// A tab over the top of the screen and its button over the bottom, each with a text under it.
const switcher = (id: string) =>
  html(
    `<p id="under-panel">Under the panel</p><p id="under-button" style="position:absolute;top:850px;margin:0">Low</p>` +
      `<aside id="${id}" aria-label="Roles" style="position:fixed;top:0;left:0;right:0;height:200px;background:#f0f"></aside>` +
      `<button aria-controls="${id}" aria-label="Switch" style="position:fixed;bottom:0;left:0;width:100px;height:100px;border:0;background:#0ff"></button>`,
  );

test('screen-check/AC-16: the dev role switcher hides nothing and is not in the pictures', async ({
  page,
  context,
}, testInfo) => {
  expect(await faultsOf(page, testInfo, switcher('dev-rolwisselaar'))).toStrictEqual([]);

  const file = picture(testInfo.outputPath('sample'), '375-light.png');
  const colors = await readPicture<string[]>(context, file, 'return [at(300, 100), at(50, canvas.height - 20)];');
  expect(colors).toStrictEqual(['255,255,255', '255,255,255']);
  await expect(page.locator('#dev-rolwisselaar'), 'the switcher is back').toBeVisible();
  expect(await page.evaluate<boolean>("document.documentElement.hasAttribute('data-theme')")).toBe(false);
});

test('screen-check/AC-16: the same element with another id is refused', async ({ page }, testInfo) => {
  const lines = ofKind(await faultsOf(page, testInfo, switcher('other-switcher')), 'hidden');

  expect(naming(lines, 'under-panel').join('\n')).toContain('other-switcher');
  expect(naming(lines, 'under-button')).not.toStrictEqual([]);
});

// ---- AC-17 to AC-20: the one error and the pictures ------------------------------------------------------------------

test('screen-check/AC-17: one error holds all faults, one line per fault, with the pictures', async ({
  page,
}, testInfo) => {
  const content = html(
    '<button id="small" style="min-width:0;width:30px">S</button><button id="nameless"></button>' +
      '<button id="past" style="display:block">Past</button>',
    '@media (max-width: 375px) { #past { width: 60px; margin-left: calc(100vw - 40px) } }',
  );

  const lines = await faultsOf(page, testInfo, content);

  expect(naming(ofKind(lines, 'target under 44 px'), 'small')).toHaveLength(1);
  expect(naming(ofKind(lines, 'axe'), 'nameless')).toHaveLength(1);
  const past = naming(ofKind(lines, 'sideways scrolling'), 'past');
  expect(past).toHaveLength(1);
  expect(past[0]).toContain(' sticks out 20 px (');
  expect(widthsOf(past)).toStrictEqual(['320', '375']);
  expect([...pictures(testInfo.outputPath('sample')).keys()].sort()).toStrictEqual(PICTURES);
});

test('screen-check/AC-17: the same description on more elements says how many', async ({ page }, testInfo) => {
  const content = html('<button style="min-width:0;width:30px">Delete</button> '.repeat(5));

  const lines = ofKind(await faultsOf(page, testInfo, content), 'target under 44 px');

  expect(lines).toHaveLength(1);
  expect(lines[0]).toContain(' is 30 x 44 (5 elements) (');
});

test('screen-check/AC-17: an unexpected error late in the check keeps the faults found until then', async ({
  page,
}, testInfo) => {
  // The first focus takes the measuring code away: the next focus step and the cleanup both fail.
  await page.setContent(
    html(
      '<button id="small" style="min-width:0;width:30px">S</button> <button onfocus="delete window.__screenCheck">B</button>',
    ),
  );

  const message = await inspectScreen({ name: 'late', shows: page.locator('h1'), folder: testInfo.outputPath() }).then(
    () => 'passed',
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  );

  expect(message).toContain('screen-check: late stopped: ');
  expect(message, 'the first error, not the one of the cleanup').toContain("(reading 'focus')");
  expect(message).toContain('- target under 44 px: button#small');
});

test('screen-check/AC-18: what the screen must show is gone at one width', async ({ page }, testInfo) => {
  await page.setContent(html('<p id="shows">Row</p>', '@media (width: 768px) { #shows { display: none } }'));

  const lines = ofKind(await faults(page.locator('#shows'), testInfo), 'gone');

  expect(lines).toHaveLength(1);
  expect(lines[0]).toContain('- gone: what the screen must show is not visible (');
  expect(widthsOf(lines)).toStrictEqual(['768']);
});

test('screen-check/AC-18: gone everywhere, the whole list still comes out of a test of 5 seconds', async ({
  page,
}, testInfo) => {
  test.setTimeout(5000);
  await page.setContent(html('<button id="nameless"></button>'));
  const name = 'screen-check-ac18';
  let lines: string[] = [];

  try {
    // checkScreen, because it is the call that gives a test its extra time.
    await checkScreen(name, page.locator('#not-there'));
  } catch (error) {
    lines = faultLines(error, name);
  } finally {
    rmSync(path.join(testInfo.project.outputDir, 'screens', name), { recursive: true, force: true });
  }

  expect(widthsOf(ofKind(lines, 'gone'))).toStrictEqual(WIDTHS.map(String));
  expect(naming(ofKind(lines, 'axe'), 'nameless')).toHaveLength(1);
});

// A color of its own per width and theme, so that a frame of the overview can be told from the others.
const FRAMES = ['255,208,208', '64,0,0', '208,255,208', '0,64,0'];
const colored = (length: number) =>
  html(
    `<div style="height:${String(length)}px"></div>`,
    'body{background:#ffd0d0} html[data-theme=dark] body{background:#400000} @media (min-width: 1000px) { body{background:#d0ffd0} html[data-theme=dark] body{background:#004000} }',
  );

interface Frame {
  readonly color: string;
  readonly width: number;
  readonly height: number;
  readonly top: number;
  /** What stands above the frame: its label. */
  readonly label: string;
}

/** The frames of an overview from left to right: the runs of the four colors on a row that all frames cross. */
function frames(context: BrowserContext, file: Buffer): Promise<Frame[]> {
  return readPicture<Frame[]>(
    context,
    file,
    `const known = ${JSON.stringify(FRAMES)};
    const row = [];
    for (let x = 0; x < canvas.width; x += 1) row.push(at(x, 500));
    const found = [];
    for (let x = 0; x < row.length; ) {
      let end = x;
      while (end < row.length && row[end] === row[x]) end += 1;
      if (known.includes(row[x]) && end - x > 100) {
        const column = end - 10;
        let top = 500;
        while (top > 0 && at(column, top - 1) === row[x]) top -= 1;
        let bottom = 500;
        while (bottom < canvas.height - 1 && at(column, bottom + 1) === row[x]) bottom += 1;
        const label = top === 0 ? [] : Array.from(g.getImageData(x, 0, end - x, top).data);
        const flat = new Set();
        for (let i = 0; i < label.length; i += 4) flat.add(label.slice(i, i + 3).join(','));
        found.push({ color: row[x], width: end - x, height: bottom - top + 1, top, label: flat.size < 2 ? '' : label.join() });
      }
      x = end;
    }
    return found;`,
  );
}

test('screen-check/AC-19: the overview holds four labelled frames in order, cut at 2400 px', async ({
  page,
  context,
}, testInfo) => {
  await page.setContent(colored(3000));
  expect(await faults(page.locator('h1'), testInfo, 'long')).toStrictEqual([]);
  const folder = testInfo.outputPath('long');

  for (const name of ['375-light.png', '375-dark.png', '1280-light.png', '1280-dark.png'])
    expect(size(picture(folder, name)).height, `${name} holds the whole page`).toBeGreaterThanOrEqual(3000);
  const overview = picture(folder, 'overview.png');
  const found = await frames(context, overview);
  expect(found.map((frame) => frame.color)).toStrictEqual(FRAMES);
  // Phones at full size, computers at half.
  for (const [index, width] of [375, 375, 640, 640].entries())
    expect(Math.abs((found[index]?.width ?? 0) - width), `width of frame ${String(index)}`).toBeLessThanOrEqual(4);
  for (const phone of found.slice(0, 2)) {
    expect(phone.height).toBeGreaterThan(2300);
    expect(phone.height).toBeLessThanOrEqual(2400);
  }
  for (const computer of found.slice(2)) {
    expect(computer.height).toBeGreaterThan(1450);
    expect(computer.height).toBeLessThan(1600);
  }
  for (const frame of found) expect(frame.label, 'a label above each frame').not.toBe('');
  expect(size(overview).height).toBeLessThan(2600);

  // The same name on a short page: the label of a phone differs only in what it says about the cut.
  await page.setContent(colored(1000));
  await inspectScreen({ name: 'long', shows: page.locator('h1'), folder: testInfo.outputPath('short') });
  const short = await frames(context, picture(testInfo.outputPath('short'), 'overview.png'));
  expect(short.map((frame) => frame.color)).toStrictEqual(FRAMES);
  expect(short[0]?.label).not.toBe(found[0]?.label);
});

for (const [index, name] of ['a/b', '..', 'two words', ''].entries()) {
  test(`screen-check/AC-20: the name ${JSON.stringify(name)} is refused before anything is written`, async ({
    page,
  }, testInfo) => {
    await page.setContent(CLEAN);
    const folder = testInfo.outputPath(`refused-${String(index)}`, 'inner');

    await expect(inspectScreen({ name, shows: page.locator('h1'), folder })).rejects.toThrow(
      new Error(`screen-check: "${name}" may hold only letters, digits, - and _`),
    );
    expect([...pictures(testInfo.outputDir).keys()]).toStrictEqual([]);
    expect(existsSync(folder)).toBe(false);
  });
}

test('screen-check/AC-20: a name of letters, digits, - and _ is taken', async ({ page }, testInfo) => {
  await page.setContent(CLEAN);
  expect(await faults(page.locator('h1'), testInfo, 'Ok-name_2')).toStrictEqual([]);
});

// ---- AC-21 to AC-23: opening an entry of the table -------------------------------------------------------------------

const ORIGIN = 'http://screens.test';

async function serve(page: Page): Promise<void> {
  await page.route('**/*', (route) => route.fulfill({ contentType: 'text/html', body: html('') }));
}

const KEYS = ['/customers/$id', '/customers/new', '/report/{$id}.pdf', '/{-$lang}/about', '/files/$'];

/** A table with an entry per key, each of which goes to `visit`. */
function table(visit: string): Screens {
  return Object.fromEntries(
    KEYS.map((key) => [
      key,
      async ({ page }) => {
        await page.goto(`${ORIGIN}${visit}`);
        return page.locator('h1');
      },
    ]),
  );
}

for (const [key, address] of [
  ['/customers/$id', '/customers/7'],
  ['/customers/new', '/customers/new'],
  ['/report/{$id}.pdf', '/report/7.pdf'],
  ['/{-$lang}/about', '/about'],
  ['/{-$lang}/about', '/nl/about'],
  ['/files/$', '/files/a/b'],
] as const) {
  test(`screen-check/AC-21: ${address} passes for ${key}`, async ({ page, browser }) => {
    await serve(page);

    const shows = await openScreen({ screens: table(address), address: key, page, browser });

    await expect(shows).toHaveText('Screen');
  });
}

for (const [key, address] of [
  ['/customers/$id', '/customers'],
  ['/customers/$id', '/customers/7/edit'],
  ['/customers/$id', '/customers/new'],
  ['/report/{$id}.pdf', '/report/7'],
  ['/{-$lang}/about', '/a/b/about'],
] as const) {
  test(`screen-check/AC-21: ${address} is refused for ${key}, with key and address`, async ({ page, browser }) => {
    await serve(page);

    const message = await openScreen({ screens: table(address), address: key, page, browser }).then(
      () => 'passed',
      (error: unknown) => (error instanceof Error ? error.message : String(error)),
    );

    expect(message).toContain(key);
    expect(message.replaceAll(key, '')).toContain(address);
    expect(message).toContain(', which is not its address');
  });
}

const failure = (run: Promise<unknown>): Promise<string> =>
  run.then(
    () => 'passed',
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  );

test('screen-check/AC-21: no message holds the query, which can carry a token', async ({ page, browser }) => {
  await serve(page);
  const second = await page.context().newPage();
  await serve(second);
  const to = `${ORIGIN}/x?token=secret`;
  const entry =
    (shown: (own: Page) => Locator): Screens[string] =>
    async ({ page: own }) => {
      await own.goto(to);
      await second.goto(to);
      return shown(own);
    };
  const open = (address: string, shown: (own: Page) => Locator) =>
    failure(openScreen({ screens: { [address]: entry(shown) }, address, page, browser }));

  const messages = [
    await open('/x', (own) => own.locator('#not-there')),
    await open('/y', (own) => own.locator('h1')),
    await open('/x', () => second.locator('h1')),
  ];

  expect(messages[0]).toContain('shows nothing at /x');
  expect(messages[1]).toContain('arrived at /x');
  expect(messages[2]).toContain('of another page than /x');
  expect(messages.join('\n')).not.toContain('secret');
});

const SILENCERS: Readonly<Record<string, string>> = {
  'skip()': 'test.skip();',
  'skip(true)': 'test.skip(true);',
  'fixme()': 'test.fixme();',
  'fail()': 'test.fail();',
  'skip(), caught': 'try { test.skip(); } catch {}',
  'skip(true), caught': 'try { test.skip(true); } catch {}',
  'fixme(), caught': 'try { test.fixme(); } catch {}',
  'skip(), then throws': "try { test.skip(); } catch {} throw new Error('after');",
  'skip(true), then throws': "try { test.skip(true); } catch {} throw new Error('after');",
  'fixme(), then throws': "try { test.fixme(); } catch {} throw new Error('after');",
  'fail(), then throws': "test.fail(); throw new Error('after');",
};

/** A test file with one test per entry, each run through openScreen; `control` has an entry that does nothing odd. */
function sampleSpec(): string {
  const cases = Object.entries({ control: '', ...SILENCERS }).map(
    ([title, body]) => `test(${JSON.stringify(title)}, async ({ page, browser }) => {
  await page.route('**/*', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Screen</h1>' }));
  const screens = {
    '/x': async ({ page }) => {
      await page.goto('${ORIGIN}/x');
      ${body}
      return page.locator('h1');
    },
  };
  await openScreen({ screens, address: '/x', page, browser });
  // As checkScreen can fail: an expected failure must not survive openScreen.
  ${body.includes('test.fail') ? "throw new Error('a fault of the screen');" : ''}
});`,
  );
  return [
    "import { test } from '@playwright/test';",
    `import { openScreen } from ${JSON.stringify(path.join(ROOT, 'e2e/support/open-screen.ts'))};`,
    ...cases,
  ].join('\n');
}

const result = z.object({ error: z.object({ message: z.string() }).optional() });
const report = z.object({
  suites: z.array(
    z.object({
      specs: z.array(
        z.object({ title: z.string(), tests: z.array(z.object({ status: z.string(), results: z.array(result) })) }),
      ),
    }),
  ),
});

test('screen-check/AC-22: an entry that skips or expects a failure makes the test red', () => {
  const testInfo = test.info();
  test.setTimeout(60_000);
  const dir = mkdtempSync(path.join(tmpdir(), 'open-screen-'));
  const modules = path.join(dir, 'node_modules');
  try {
    symlinkSync(path.join(ROOT, 'node_modules'), modules);
    writeFileSync(path.join(dir, 'package.json'), '{ "type": "module" }\n');
    const use = { launchOptions: testInfo.project.use.launchOptions ?? {} };
    writeFileSync(
      path.join(dir, 'playwright.config.mjs'),
      `export default ${JSON.stringify({ testDir: '.', workers: 1, outputDir: './out', use })};\n`,
    );
    writeFileSync(path.join(dir, 'sample.spec.ts'), sampleSpec());

    const run = spawnSync(
      process.execPath,
      [path.join(modules, '@playwright/test/cli.js'), 'test', '--reporter=json'],
      { cwd: dir, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
    );

    const specs = report.parse(JSON.parse(run.stdout)).suites.flatMap((suite) => suite.specs);
    for (const spec of specs.filter(({ title }) => title !== 'control'))
      expect(spec.tests[0]?.results[0]?.error?.message, spec.title).toContain(
        'may not skip the test or expect it to fail',
      );
    const outcomes = specs.map((spec) => [spec.title, spec.tests[0]?.status]);
    expect(Object.fromEntries(outcomes), run.stdout).toStrictEqual({
      control: 'expected',
      ...Object.fromEntries(Object.keys(SILENCERS).map((title) => [title, 'unexpected'])),
    });
    expect(run.status).toBe(1);
  } finally {
    // The link first, so that removing the folder can never reach the packages of the repo.
    rmSync(modules, { force: true });
    rmSync(dir, { recursive: true, force: true });
  }
});

test('screen-check/AC-23: an entry that returns a locator of another page is refused', async ({ page, browser }) => {
  await serve(page);
  const second = await page.context().newPage();
  await serve(second);
  const entry =
    (returned: Page): Screens[string] =>
    async ({ page: own }) => {
      await own.goto(`${ORIGIN}/x`);
      await second.goto(`${ORIGIN}/x`);
      return returned.locator('h1');
    };
  const open = (returned: Page) =>
    openScreen({ screens: { '/x': entry(returned) }, address: '/x', page, browser }).then(
      () => 'passed',
      (error: unknown) => (error instanceof Error ? error.message : String(error)),
    );

  expect(await open(page)).toBe('passed');
  expect(await open(second)).toContain('returns a locator of another page than /x');
});
