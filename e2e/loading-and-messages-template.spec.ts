import { expect, test, type Locator, type Page } from '@playwright/test';
import path from 'node:path';
import { accountPaths } from '../src/shared/account.ts';
import { copy } from '../src/web/copy/ui.ts';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { addStyle, readStyles } from './support/app-theme.ts';
import { collectCspViolations, scanAxe } from './support/axe.ts';
import { coreTexts } from './support/language.ts';
import { signIn } from './support/own-account.ts';

// Spec loading-and-messages: skeletons in the shape of what comes and messages that slide, in a real browser. Template
// only: it measures the default theme and the screens of the template. Slow answers are the real ones, held with
// page.route and then let through. Motion is measured with paused animations or frame by frame.
test.use({ reducedMotion: 'no-preference' });

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

// Runs a function, written as text, on the element of the locator: e2e has no DOM types. The value goes as an argument.
async function onElement<Result>(locator: Locator, source: string, value: unknown = null): Promise<Result> {
  await locator.evaluate((element: unknown, argument: unknown) => {
    Reflect.set(globalThis, '__element', element);
    Reflect.set(globalThis, '__argument', argument);
  }, value);
  return locator.page().evaluate<Result>(`(${source})(window.__element, window.__argument)`);
}

const styleOf = (locator: Locator, props: readonly string[]) => locator.evaluate(readStyles, props);
const styleValue = async (locator: Locator, prop: string) => (await styleOf(locator, [prop]))[prop] ?? '';
const overflow = (page: Page) => page.evaluate<number>('document.documentElement.scrollWidth - window.innerWidth');

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (found === null) throw new Error('not drawn');
  return found;
}

const TEXT_200 = '/__e2e__/shells/text-200.css';

async function largeText(page: Page): Promise<void> {
  await page.route(`**${TEXT_200}`, (route) =>
    route.fulfill({ path: path.join(import.meta.dirname, 'fixtures/shells/text-200.css'), contentType: 'text/css' }),
  );
  await page.addStyleTag({ url: TEXT_200 });
}

// --- The harness (e2e/fixtures/loading-and-messages-harness.js), on the sign-in screen: no account needed. -----------
const HARNESS = 'e2e/fixtures/loading-and-messages-harness.js';

async function openPage(page: Page): Promise<void> {
  await page.goto(accountPaths.login);
  await expect(page.getByRole('button', { name: copy.login.submit, exact: true })).toBeVisible();
}

const IMPORT_HARNESS = `async (file) => {
  // Where the dev server has the project: main.tsx imports core by its full path.
  const main = await (await fetch('/main.tsx')).text();
  const root = /\\/@fs[^"']*?(?=\\/src\\/core\\/)/.exec(main)[0];
  return import(root + '/' + file);
}`;

// \`after\` runs in the same task as the first render, so nothing of the animations has passed yet.
async function mount(page: Page, spec: object, after = '() => null'): Promise<Locator> {
  await onElement(
    page.locator('body'),
    `async (body, [file, spec]) => {
      const harness = await (${IMPORT_HARNESS})(file);
      const host = body.appendChild(document.createElement('div'));
      harness.render(host, 'one', spec);
      (${after})(host);
    }`,
    [HARNESS, spec],
  );
  return page.locator('[data-harness="one"]');
}

const ALL_SHAPES = [{ shape: 'lines' }, { shape: 'list' }, { shape: 'card' }, { shape: 'table', columns: 6 }] as const;

const shape = (host: Locator, name: string) => host.locator(`[data-shape="${name}"] > [aria-hidden="true"]`);
const barsOf = (root: Locator) => root.locator('[data-skeleton-bar]');

// --- The real lists. -------------------------------------------------------------------------------------------------
// Holds the real answer of one address until release() is called.
async function hold(page: Page, pathname: string): Promise<() => void> {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    (url) => url.pathname === pathname,
    async (route) => {
      await gate;
      await route.fallback();
    },
  );
  return () => {
    release();
  };
}

const loadingSkeleton = (page: Page) => page.locator('main p[role="status"] + [aria-hidden="true"]');

interface Shape {
  readonly frame: { x: number; y: number; width: number };
  readonly heading: number;
  readonly rows: readonly { y: number; height: number }[];
}

async function tableShape(table: Locator): Promise<Shape> {
  await expect(table.locator('tbody > tr').nth(2)).toBeVisible();
  const frame = await box(table.locator('xpath=..'));
  const rows = [];
  for (const index of [0, 1, 2]) {
    const row = await box(table.locator('tbody > tr').nth(index));
    rows.push({ y: row.y, height: row.height });
  }
  // On a phone the rows are cards and no heading is displayed.
  const heading = (await table.locator('thead').isVisible()) ? (await box(table.locator('thead'))).height : 0;
  return { frame, heading, rows };
}

function sameShape(real: Shape, skeleton: Shape): void {
  const close = (a: number, b: number, what: string) => {
    expect(Math.abs(a - b), `${what}: ${String(a)} and ${String(b)}`).toBeLessThanOrEqual(1);
  };
  close(real.frame.y, skeleton.frame.y, 'top of the frame');
  close(real.frame.x, skeleton.frame.x, 'left of the frame');
  close(real.frame.width, skeleton.frame.width, 'width of the frame');
  close(real.heading, skeleton.heading, 'height of the heading');
  for (const [index, row] of real.rows.entries()) {
    close(row.y, skeleton.rows[index]?.y ?? Number.NaN, `top of row ${String(index)}`);
    close(row.height, skeleton.rows[index]?.height ?? Number.NaN, `height of row ${String(index)}`);
  }
}

// What stands above the list.
const above = async (page: Page) => [
  await box(page.getByRole('heading', { level: 1 })),
  await box(page.locator('main button').first()),
];

// Opens the screen with its list held, measures the skeleton, lets the answer through and measures the list.
async function compareWithRealList(page: Page, api: string, address: string): Promise<void> {
  const release = await hold(page, api);
  await page.goto(address);
  const skeleton = loadingSkeleton(page).locator('table');
  await expect(skeleton).toBeVisible();
  const [before, shapeBefore] = [await above(page), await tableShape(skeleton)];
  release();
  await expect(loadingSkeleton(page)).toHaveCount(0);
  const real = page.getByRole('table');
  sameShape(await tableShape(real), shapeBefore);
  expect(await above(page)).toStrictEqual(before);
}

async function openAccounts(page: Page): Promise<void> {
  const admin = await createAccount('admin', { totp: true });
  for (let index = 0; index < 3; index += 1) await createAccount('user');
  await signIn(page, admin);
}

const pdf = (name: string) => ({ name, mimeType: 'application/pdf', buffer: Buffer.alloc(64, 7) });

// A user with three files, uploaded through the screen.
async function openFiles(page: Page): Promise<void> {
  await signIn(page, await createAccount('user'));
  await page.goto('/bestanden');
  for (const name of ['one.pdf', 'two.pdf', 'three.pdf']) {
    await page.getByRole('button', { name: copy.files.upload, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: copy.files.uploadDialog.title });
    await dialog.getByLabel(copy.files.uploadDialog.field).setInputFiles(pdf(name));
    await dialog.getByRole('button', { name: copy.files.uploadDialog.submit, exact: true }).click();
    await expect(page.getByRole('row').filter({ hasText: name })).toBeVisible();
    await expect(dialog).toBeHidden();
  }
}

for (const width of [375, 1280]) {
  test(`loading-and-messages/AC-3: at ${String(width)} px nothing of the account list moves when the data comes`, async ({
    page,
  }) => {
    await openAccounts(page);
    await page.setViewportSize({ width, height: 900 });
    await compareWithRealList(page, '/api/accounts', accountPaths.accounts);
  });

  test(`loading-and-messages/AC-4: at ${String(width)} px nothing of the file list moves when the data comes`, async ({
    page,
  }) => {
    await openFiles(page);
    await page.setViewportSize({ width, height: 900 });
    await compareWithRealList(page, '/api/files', '/bestanden');
  });
}

test('loading-and-messages/AC-6: with a low --table-row-height the buttons decide, in both alike', async ({ page }) => {
  await openAccounts(page);
  const release = await hold(page, '/api/accounts');
  await page.goto(accountPaths.accounts);
  const skeleton = loadingSkeleton(page).locator('tbody > tr').first();
  await expect(skeleton).toBeVisible();
  await addStyle(page, ':root { --table-row-height: 3rem; }');
  const height = (await box(skeleton)).height;
  release();
  const withButton = page
    .getByRole('table')
    .locator('tbody > tr')
    .filter({ has: page.locator('button') });
  await expect(withButton.first()).toBeVisible();
  expect(Math.abs((await box(withButton.first())).height - height)).toBeLessThanOrEqual(1);
});

// --- The shapes. -----------------------------------------------------------------------------------------------------
test('loading-and-messages/AC-7: the skeleton of a list has the frame and the rows of a real list with avatars', async ({
  page,
}) => {
  await openPage(page);
  const host = await mount(page, { realList: true, skeletons: [{ shape: 'list' }] });
  const real = host.locator('[data-real] ul');
  const skeleton = shape(host, 'list').locator('xpath=descendant-or-self::ul');
  await expect(real.locator('li')).toHaveCount(3);
  await expect(skeleton.locator('li')).toHaveCount(3);
  const [a, b] = [await box(real), await box(skeleton)];
  for (const key of ['x', 'width', 'height'] as const) expect(Math.abs(a[key] - b[key]), key).toBeLessThanOrEqual(1);
  for (const index of [0, 1, 2]) {
    const rows = [await box(real.locator('li').nth(index)), await box(skeleton.locator('li').nth(index))];
    expect(Math.abs((rows[0]?.height ?? 0) - (rows[1]?.height ?? Number.NaN))).toBeLessThanOrEqual(1);
  }
});

test('loading-and-messages/AC-8: a table skeleton follows the row height, corners and border an app sets', async ({
  page,
}) => {
  await openPage(page);
  const host = await mount(page, { skeletons: [{ shape: 'table', columns: 4 }] });
  const table = shape(host, 'table').locator('table');
  await expect(table.locator('tbody > tr')).toHaveCount(3);
  await addStyle(page, ':root { --table-row-height: 6rem; --card-radius: 13px; --card-border-width: 3px; }');
  const height = (await box(table.locator('tbody > tr').first())).height;
  expect(height).toBeGreaterThanOrEqual(95.5);
  expect(height).toBeLessThanOrEqual(97.5);
  expect(await styleOf(table.locator('xpath=..'), ['border-top-left-radius', 'border-top-width'])).toStrictEqual({
    'border-top-left-radius': '13px',
    'border-top-width': '3px',
  });
});

// How far anything inside sticks out of the box, or scrolls in it.
const STICKS_OUT = `(root) => {
  const edge = root.getBoundingClientRect().right;
  return Math.max(0, ...[root, ...root.querySelectorAll('*')].map((node) =>
    Math.max(node.getBoundingClientRect().right - edge, node.scrollWidth - node.clientWidth)));
}`;

test('loading-and-messages/AC-9: no shape scrolls sideways at 320 px with text at 200 %', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await openPage(page);
  await largeText(page);
  const host = await mount(page, { skeletons: ALL_SHAPES });
  for (const { shape: name } of ALL_SHAPES) {
    const wrapper = host.locator(`[data-shape="${name}"]`);
    expect(await barsOf(wrapper).count(), name).toBeGreaterThan(0);
    expect(await onElement<number>(wrapper, STICKS_OUT), name).toBeLessThanOrEqual(0.5);
  }
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

// Per bar: what the eye gets of it, its colour, and the colour behind it.
const BARS = `(root) => [...root.querySelectorAll('[data-skeleton-bar]')].map((bar) => {
  let opacity = 1;
  for (let node = bar; node !== null; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity);
  let behind = bar.parentElement;
  while (behind !== null && getComputedStyle(behind).backgroundColor === 'rgba(0, 0, 0, 0)') behind = behind.parentElement;
  return {
    opacity,
    color: getComputedStyle(bar).backgroundColor,
    behind: getComputedStyle(behind ?? document.body).backgroundColor,
    radius: getComputedStyle(bar).borderTopLeftRadius,
  };
})`;

interface Bar {
  readonly opacity: number;
  readonly color: string;
  readonly behind: string;
  readonly radius: string;
}

async function readBars(root: Locator): Promise<Bar[]> {
  const bars = await onElement<Bar[]>(root, BARS);
  expect(bars.length).toBeGreaterThan(0);
  return bars;
}

const runningIn = (root: Locator) => onElement<number>(root, '(el) => el.getAnimations({ subtree: true }).length');

test('loading-and-messages/AC-10: with reduced motion the bars stand still at full opacity', async ({ page }) => {
  await openPage(page);
  const host = await mount(page, { skeletons: ALL_SHAPES });
  // With motion allowed they do breathe.
  expect(await runningIn(host)).toBeGreaterThan(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(() => runningIn(host)).toBe(0);
  for (const bar of await readBars(host)) expect(bar.opacity).toBe(1);
});

test('loading-and-messages/AC-11: in high contrast mode the bars differ from the background', async ({ page }) => {
  await openPage(page);
  const host = await mount(page, { skeletons: ALL_SHAPES });
  await page.emulateMedia({ forcedColors: 'active' });
  for (const bar of await readBars(host)) {
    expect(bar.color).not.toBe('rgba(0, 0, 0, 0)');
    expect(bar.color).not.toBe(bar.behind);
  }
});

const TOKEN_COLOR = `(body, name) => {
  const probe = body.appendChild(document.createElement('div'));
  probe.style.backgroundColor = 'var(' + name + ')';
  const color = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return color;
}`;

test('loading-and-messages/AC-12: with more contrast asked a bar has the colour of muted text', async ({ page }) => {
  await openPage(page);
  const host = await mount(page, { skeletons: ALL_SHAPES });
  const muted = await onElement<string>(page.locator('body'), TOKEN_COLOR, '--muted-foreground');
  expect((await readBars(host))[0]?.color).not.toBe(muted);
  await page.emulateMedia({ contrast: 'more' });
  for (const bar of await readBars(host)) expect(bar.color).toBe(muted);
});

const DURATIONS = `(root) => root.getAnimations({ subtree: true }).map((a) => a.effect.getComputedTiming().duration)`;

test('loading-and-messages/AC-15: colour, corners, delay and duration of the bars follow the tokens of an app', async ({
  page,
}) => {
  await openPage(page);
  await addStyle(
    page,
    ':root { --skeleton-color: rgb(1, 2, 3); --skeleton-radius: 3px; --skeleton-delay: 900ms; --skeleton-duration: 5000ms; }',
  );
  const host = await mount(page, { skeletons: [{ shape: 'lines' }] });
  for (const bar of await readBars(host)) {
    expect(bar.color).toBe('rgb(1, 2, 3)');
    expect(bar.radius).toBe('3px');
  }
  const durations = await onElement<number[]>(host, DURATIONS);
  expect(durations.length).toBeGreaterThan(0);
  for (const duration of durations) expect(duration).toBe(5000);

  await addStyle(page, ':root { --skeleton-duration: 0ms; }');
  for (let frame = 0; frame < 3; frame += 1) for (const bar of await readBars(host)) expect(bar.opacity).toBe(1);

  await openPage(page);
  await addStyle(page, ':root { --skeleton-delay: 900ms; }');
  const wrapper = wrapperIn(await mount(page, { view: {} }, FREEZE));
  await seek(wrapper, 899);
  expect(await styleValue(wrapper, 'visibility')).toBe('hidden');
  await seek(wrapper, 901);
  expect(await styleValue(wrapper, 'visibility')).toBe('visible');
});

// --- AsyncView: the delay. -------------------------------------------------------------------------------------------
// Pauses the animations of the wrapper at their start, in the task of the first render.
const FREEZE = `(host) => {
  for (const animation of host.firstElementChild.getAnimations()) {
    animation.pause();
    animation.currentTime = 0;
  }
}`;

const wrapperIn = (host: Locator) => host.locator('p[role="status"].sr-only').locator('xpath=..');

async function seek(wrapper: Locator, time: number): Promise<void> {
  await expect(wrapper).toHaveCount(1);
  const count = await onElement<number>(
    wrapper,
    `(el, time) => el.getAnimations().map((animation) => { animation.pause(); animation.currentTime = time; }).length`,
    time,
  );
  expect(count).toBeGreaterThan(0);
}

test('loading-and-messages/AC-16: hidden and unheard until 300 ms, then visible, in the same place', async ({
  page,
}) => {
  await openPage(page);
  const host = await mount(page, { view: {} }, FREEZE);
  const wrapper = wrapperIn(host);
  await seek(wrapper, 299);
  expect(await styleValue(wrapper, 'visibility')).toBe('hidden');
  await expect(host.getByRole('status')).toHaveCount(0);
  const before = await box(wrapper);
  expect(before.height).toBeGreaterThan(0);

  await seek(wrapper, 301);
  expect(await styleValue(wrapper, 'visibility')).toBe('visible');
  await expect(host.getByRole('status')).toHaveCount(1);
  await expect(host.getByRole('status')).toHaveText(coreTexts.loading);
  expect(await box(wrapper)).toStrictEqual(before);
});

// The visibility of the wrapper in every frame, from the render until the data stands there.
const WATCH = `async (body, [file, spec]) => {
  const harness = await (${IMPORT_HARNESS})(file);
  const host = body.appendChild(document.createElement('div'));
  const seen = [];
  return new Promise((done) => {
    let after = 0;
    const frame = () => {
      const status = host.querySelector('p[role="status"]');
      if (status !== null) seen.push({
        visibility: getComputedStyle(status.parentElement).visibility,
        screenReaderOnly: status.classList.contains('sr-only'),
      });
      else if (seen.length > 0) after += 1;
      if (after < 3) requestAnimationFrame(frame);
      else done(seen);
    };
    harness.render(host, 'one', spec);
    frame();
  });
}`;

test('loading-and-messages/AC-17: an answer within the delay never shows the wrapper', async ({ page }) => {
  await openPage(page);
  const seen = await onElement<{ visibility: string; screenReaderOnly: boolean }[]>(page.locator('body'), WATCH, [
    HARNESS,
    { view: { answerAfter: 100 } },
  ]);
  expect(seen.length).toBeGreaterThan(2);
  expect(seen.filter((frame) => !frame.screenReaderOnly)).toStrictEqual([]);
  expect(seen.filter((frame) => frame.visibility !== 'hidden')).toStrictEqual([]);
});

for (const motion of ['no-preference', 'reduce'] as const) {
  test(`loading-and-messages/AC-18: 10 ms after the delay the skeleton fades in (motion: ${motion})`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: motion });
    await openPage(page);
    const wrapper = wrapperIn(await mount(page, { view: {} }, FREEZE));
    await seek(wrapper, 290);
    expect(await styleValue(wrapper, 'visibility')).toBe('hidden');
    await seek(wrapper, 310);
    expect(await styleValue(wrapper, 'visibility')).toBe('visible');
    const opacity = Number(await styleValue(wrapper, 'opacity'));
    if (motion === 'reduce') expect(opacity).toBe(1);
    else {
      expect(opacity).toBeGreaterThan(0);
      expect(opacity).toBeLessThan(0.2);
    }
  });
}

test('loading-and-messages/AC-19: with --skeleton-delay: 0ms the wrapper is visible in the first frame', async ({
  page,
}) => {
  await openPage(page);
  await addStyle(page, ':root { --skeleton-delay: 0ms; }');
  const seen = await onElement<{ visibility: string; screenReaderOnly: boolean }[]>(page.locator('body'), WATCH, [
    HARNESS,
    { view: { answerAfter: 100 } },
  ]);
  expect(seen[0]).toStrictEqual({ visibility: 'visible', screenReaderOnly: true });
});

// --- Messages. -------------------------------------------------------------------------------------------------------
async function messages(page: Page, spec: object = {}): Promise<Locator> {
  await openPage(page);
  const host = await mount(page, { messages: true, ...spec });
  await page.waitForFunction('window.__toast !== undefined');
  return host;
}

const cards = (host: Locator) => host.locator('[data-toaster]').locator('[role="status"], [role="alert"]');
const cardOf = (host: Locator, text: string) => cards(host).filter({ hasText: text });
const closeOf = (card: Locator) => card.getByRole('button', { name: coreTexts.close, exact: true });
const trackOf = (card: Locator) => card.locator('[data-toast-line]');
const fillOf = (card: Locator) => trackOf(card).locator('> *');

// Adds a message and goes on in the very task in which it appears: \`then(card, done)\`.
const arrive = (then: string) => `(host, [method, text]) => new Promise((done) => {
  const watcher = new MutationObserver(() => {
    const card = [...host.querySelectorAll('[role="status"], [role="alert"]')]
      .find((each) => each.textContent.includes(text));
    if (card === undefined) return;
    watcher.disconnect();
    (${then})(card, done);
  });
  watcher.observe(host, { childList: true, subtree: true });
  window.__toast[method](text);
})`;

async function add(host: Locator, method: 'success' | 'error', text: string): Promise<Locator> {
  const card = cardOf(host, text);
  await onElement(host, arrive('(card, done) => done(null)'), [method, text]);
  await expect(card).toHaveCount(1);
  await onElement(
    card,
    '(el) => Promise.all(el.getAnimations().map((a) => a.finished.catch(() => null))).then(() => 0)',
  );
  return card;
}

interface Place {
  readonly top: number;
  readonly opacity: number;
}

const PLACE = `(el) => ({ top: el.getBoundingClientRect().top, opacity: Number(getComputedStyle(el).opacity) })`;
const SCROLL = `(() => [document.documentElement.scrollWidth - document.documentElement.clientWidth,
  document.documentElement.scrollHeight - document.documentElement.clientHeight])()`;

// At the start and at the end of the animations that run on the element, which stay paused.
const ENDS = `(card) => {
  const animations = card.getAnimations();
  const length = Math.max(0, ...animations.map((a) => a.effect.getComputedTiming().endTime));
  const at = (time) => {
    for (const animation of animations) {
      animation.pause();
      animation.currentTime = time;
    }
    const read = ${PLACE};
    return read(card);
  };
  return {
    count: animations.length,
    length,
    height: card.getBoundingClientRect().height,
    start: at(0),
    scroll: ${SCROLL},
    end: at(length),
  };
}`;

interface Ends {
  readonly count: number;
  readonly length: number;
  readonly height: number;
  readonly start: Place;
  readonly scroll: readonly number[];
  readonly end: Place;
}

test('loading-and-messages/AC-40: a new message slides in from below and fades in, without a scrollbar', async ({
  page,
}) => {
  const host = await messages(page);
  const scroll = await page.evaluate<number[]>(SCROLL);
  const found = await onElement<Ends>(host, arrive(`(card, done) => done((${ENDS})(card))`), ['success', 'Arrived']);
  expect(found.count).toBeGreaterThan(0);
  expect(found.length).toBe(340);
  await onElement(cardOf(host, 'Arrived'), '(el) => el.getAnimations().forEach((a) => a.finish())');
  const rest = await onElement<Place>(cardOf(host, 'Arrived'), PLACE);
  expect(found.start.top - rest.top).toBeCloseTo(found.height + 24, 0);
  expect(found.start.opacity).toBe(0);
  expect(found.end.top).toBeCloseTo(rest.top, 0);
  expect(found.end.opacity).toBe(1);
  expect(rest.opacity).toBe(1);
  expect(found.scroll).toStrictEqual(scroll);
});

// Presses close and goes on in the task in which the message starts to leave.
const leaving = (then: string) => `(card) => new Promise((done) => {
  const watcher = new MutationObserver(() => {
    if (!card.hasAttribute('data-leaving')) return;
    watcher.disconnect();
    (${then})(card, done);
  });
  watcher.observe(card, { attributes: true });
  card.querySelector('button').click();
  setTimeout(() => done(null), 1000);
})`;

// The ends of the way out, and then every frame of it until the message is gone.
const WAY_OUT = `(card, done) => {
  const ends = (${ENDS})(card);
  const animations = card.getAnimations();
  for (const animation of animations) {
    animation.currentTime = 0;
    animation.play();
  }
  const frames = [];
  const frame = () => {
    if (!card.isConnected) return done({ ends, frames });
    const read = ${PLACE};
    frames.push(read(card));
    requestAnimationFrame(frame);
  };
  frame();
}`;

test('loading-and-messages/AC-41: a closed message slides down, fades out, never comes back and is gone', async ({
  page,
}) => {
  const host = await messages(page);
  const card = await add(host, 'error', 'Closing');
  const rest = await onElement<Place>(card, PLACE);
  const found = await onElement<{ ends: Ends; frames: Place[] } | null>(card, leaving(WAY_OUT));
  if (found === null) throw new Error('the message did not get data-leaving');
  const { ends, frames } = found;
  expect(ends.count).toBeGreaterThan(0);
  expect(ends.length).toBe(200);
  expect(ends.start.opacity).toBe(1);
  expect(ends.end.top - rest.top).toBeCloseTo(ends.height + 24, 0);
  expect(ends.end.opacity).toBe(0);
  expect(frames.length).toBeGreaterThan(3);
  for (const [index, now] of frames.entries()) {
    const before = frames[index - 1] ?? rest;
    expect(now.top, `frame ${String(index)}`).toBeGreaterThanOrEqual(before.top - 0.5);
    expect(now.opacity, `frame ${String(index)}`).toBeLessThanOrEqual(before.opacity + 0.01);
  }
  await expect(cards(host)).toHaveCount(0);
});

test('loading-and-messages/AC-42: above a bar at the bottom of a phone the message has faded out at the end', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  const host = await messages(page, { bar: true });
  await addStyle(page, ':root { --bottom-bar-room: 96px; }');
  await page.evaluate("document.documentElement.setAttribute('data-bottom-bar', '')");
  const card = await add(host, 'error', 'Above the bar');
  const bar = await box(host.locator('[data-bar]'));
  const shown = await box(card);
  expect(shown.y + shown.height).toBeLessThanOrEqual(bar.y);
  const found = await onElement<{ opacity: number; bottom: number } | null>(
    card,
    leaving(`(card, done) => {
      for (const animation of card.getAnimations()) {
        animation.pause();
        animation.currentTime = animation.effect.getComputedTiming().endTime;
      }
      done({ opacity: Number(getComputedStyle(card).opacity), bottom: card.getBoundingClientRect().bottom });
    }`),
  );
  expect(found?.opacity).toBe(0);
  expect(found?.bottom).toBeGreaterThan(bar.y);
});

// The place in the first frame after the message appears, and the place some frames later.
const FIRST_FRAME = `(card, done) => requestAnimationFrame(() => {
  const read = ${PLACE};
  const first = read(card);
  let frames = 30;
  const wait = () => {
    frames -= 1;
    if (frames > 0) requestAnimationFrame(wait);
    else done({ first, later: read(card) });
  };
  wait();
})`;

// How long it takes, in ms, until a closed message is out of the page.
const CLOSE_TIME = `(card) => new Promise((done) => {
  const started = performance.now();
  const frame = () => {
    if (!card.isConnected || performance.now() - started > 2000) done(performance.now() - started);
    else requestAnimationFrame(frame);
  };
  card.querySelector('button').click();
  frame();
})`;

async function inPlaceAtOnce(host: Locator, text: string): Promise<void> {
  const found = await onElement<{ first: Place; later: Place }>(host, arrive(FIRST_FRAME), ['error', text]);
  expect(found.first.opacity).toBe(1);
  expect(found.first.top).toBeCloseTo(found.later.top, 0);
}

test('loading-and-messages/AC-43: with reduced motion a message is there in the next frame and gone at once', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const host = await messages(page);
  await inPlaceAtOnce(host, 'Still');
  expect(await onElement<number>(cardOf(host, 'Still'), CLOSE_TIME)).toBeLessThan(100);
});

// Per frame from the moment the message appears until it is gone: the part of the line that is filled.
const LENGTHS = `(card, done) => {
  const started = performance.now();
  const parts = [];
  const frame = () => {
    if (!card.isConnected) return done({ parts, took: performance.now() - started });
    const track = card.querySelector('[data-toast-line]');
    if (track === null || track.firstElementChild === null) return done({ parts, took: 0 });
    parts.push(track.firstElementChild.getBoundingClientRect().width / track.getBoundingClientRect().width);
    requestAnimationFrame(frame);
  };
  frame();
}`;

test('loading-and-messages/AC-36: with reduced motion the line stands in five steps and the message stays 5 s', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const host = await messages(page);
  const found = await onElement<{ parts: number[]; took: number }>(host, arrive(LENGTHS), ['success', 'In steps']);
  const steps = found.parts
    .map((part) => Math.round(part * 100) / 100)
    .filter((part, index, all) => part !== all[index - 1]);
  if (steps.at(-1) === 0) steps.pop();
  expect(steps).toStrictEqual([1, 0.8, 0.6, 0.4, 0.2]);
  expect(found.took).toBeGreaterThan(4800);
  expect(found.took).toBeLessThan(6000);
});

test('loading-and-messages/AC-49: without line, slide and motion time the message still stays 5 s', async ({
  page,
}) => {
  const host = await messages(page);
  await addStyle(page, ':root { --toast-line-height: 0px; --toast-enter-duration: 0ms; --motion-normal: 0ms; }');
  const found = await onElement<{ first: Place; later: Place; line: number; took: number }>(
    host,
    arrive(`(card, done) => {
      const started = performance.now();
      const read = ${PLACE};
      requestAnimationFrame(() => {
        const first = read(card);
        const track = card.querySelector('[data-toast-line]');
        const line = track === null ? -1 : track.getBoundingClientRect().height;
        let later = first;
        const frame = () => {
          if (!card.isConnected) return done({ first, later, line, took: performance.now() - started });
          later = read(card);
          requestAnimationFrame(frame);
        };
        frame();
      });
    }`),
    ['success', 'Plain'],
  );
  expect(found.line).toBe(0);
  expect(found.first.opacity).toBe(1);
  expect(found.first.top).toBeCloseTo(found.later.top, 0);
  expect(found.took).toBeGreaterThan(4800);
  expect(found.took).toBeLessThan(6000);
  await add(host, 'error', 'Closed');
  expect(await onElement<number>(cardOf(host, 'Closed'), CLOSE_TIME)).toBeLessThan(100);
});

const LONG = 'A message that is long enough to wrap over more than one line on every screen that shows it.';

test('loading-and-messages/AC-34: the line is 3px, 20px from the sides, 6px from the bottom, free of text and button', async ({
  page,
}) => {
  const host = await messages(page);
  const card = await add(host, 'success', LONG);
  await card.hover();
  await expect(trackOf(card)).toHaveCount(1);
  const [outer, line] = [await box(card), await box(trackOf(card))];
  expect(line.height).toBeCloseTo(3, 1);
  expect(line.x - outer.x).toBeCloseTo(20, 0);
  expect(outer.x + outer.width - line.x - line.width).toBeCloseTo(20, 0);
  expect(outer.y + outer.height - line.y - line.height).toBeCloseTo(6, 0);
  await expect(trackOf(card)).toHaveAttribute('aria-hidden', 'true');

  const clear = async () => {
    const track = await box(trackOf(card));
    for (const part of [card.getByText(LONG, { exact: true }), closeOf(card)]) {
      const found = await box(part);
      expect(track.y).toBeGreaterThanOrEqual(found.y + found.height - 0.5);
    }
    return track;
  };
  await clear();
  await page.setViewportSize({ width: 320, height: 800 });
  await largeText(page);
  await card.hover();
  expect((await clear()).height).toBeGreaterThan(0);
});

const SHRINKING = `(card) => new Promise((done) => {
  const track = card.querySelector('[data-toast-line]');
  const started = performance.now();
  const frames = [];
  const frame = () => {
    const whole = track.getBoundingClientRect();
    const fill = track.firstElementChild.getBoundingClientRect();
    frames.push({ width: fill.width, off: whole.right - fill.right });
    if (performance.now() - started < 600) requestAnimationFrame(frame);
    else done(frames);
  };
  frame();
})`;

test('loading-and-messages/AC-35: right to left the line stays at the right side and shrinks towards it', async ({
  page,
}) => {
  const host = await messages(page);
  await page.evaluate("document.documentElement.setAttribute('dir', 'rtl')");
  const card = await add(host, 'success', 'Right to left');
  await expect(trackOf(card)).toHaveCount(1);
  const frames = await onElement<{ width: number; off: number }[]>(card, SHRINKING);
  expect(frames.length).toBeGreaterThan(3);
  for (const frame of frames) expect(Math.abs(frame.off)).toBeLessThanOrEqual(0.5);
  expect(frames.at(-1)?.width).toBeLessThan((frames[0]?.width ?? 0) - 10);
});

test('loading-and-messages/AC-37: in high contrast mode the fill of the line differs from the message', async ({
  page,
}) => {
  const host = await messages(page);
  await page.emulateMedia({ forcedColors: 'active' });
  const card = await add(host, 'success', 'Contrast');
  await card.hover();
  await expect(fillOf(card)).toHaveCount(1);
  expect((await box(fillOf(card))).width).toBeGreaterThan(0);
  const fill = await styleValue(fillOf(card), 'background-color');
  expect(fill).not.toBe('rgba(0, 0, 0, 0)');
  expect(fill).not.toBe(await styleValue(card, 'background-color'));
});

test('loading-and-messages/AC-50: the line has the colour and thickness an app sets', async ({ page }) => {
  const host = await messages(page);
  await addStyle(page, ':root { --toast-line-color: rgb(1, 2, 3); --toast-line-height: 7px; }');
  const card = await add(host, 'success', 'Own look');
  await card.hover();
  await expect(fillOf(card)).toHaveCount(1);
  expect((await box(trackOf(card))).height).toBeCloseTo(7, 1);
  expect(await styleValue(fillOf(card), 'background-color')).toBe('rgb(1, 2, 3)');
});

for (const key of ['Enter', 'Space']) {
  test(`loading-and-messages/AC-54: closed with ${key}, the focus goes back to where it was in the page`, async ({
    page,
  }) => {
    const host = await messages(page);
    const origin = host.locator('[data-origin]');
    const [first, second] = [await add(host, 'error', 'First'), await add(host, 'error', 'Second')];
    await origin.focus();
    await closeOf(first).focus();
    await closeOf(second).focus();
    await page.keyboard.press(key);
    await expect(cards(host)).toHaveCount(1);
    await expect(origin).toBeFocused();
  });
}

test('loading-and-messages/AC-55: closed with the mouse, the kit gives the focus to no element', async ({ page }) => {
  const host = await messages(page);
  const card = await add(host, 'error', 'Clicked away');
  await host.locator('[data-field]').focus();
  await onElement(
    host,
    `(el) => {
      window.__focused = [];
      el.addEventListener('focusin', (event) => window.__focused.push(event.target.tagName));
    }`,
  );
  await closeOf(card).click();
  await expect(cards(host)).toHaveCount(0);
  await page.evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
  // Only the focus that the click itself gave the close button.
  expect(await page.evaluate<string[]>('window.__focused')).toStrictEqual(['BUTTON']);
  expect(await page.evaluate<string>('document.activeElement.tagName')).toBe('BODY');
});

for (const mode of ['light', 'dark'] as const) {
  test(`loading-and-messages/AC-57: the shapes and both messages pass axe and CSP (${mode})`, async ({ page }) => {
    const csp = collectCspViolations(page);
    const host = await messages(page);
    await page.evaluate((theme: string) => {
      const root: unknown = Reflect.get(Object(Reflect.get(globalThis, 'document')), 'documentElement');
      const set: unknown = Reflect.get(Object(root), 'setAttribute');
      if (typeof set === 'function') Reflect.apply(set, root, ['data-theme', theme]);
    }, mode);
    await expect(page.locator('html')).toHaveAttribute('data-theme', mode);
    await onElement(
      page.locator('body'),
      `async (body, [file, spec]) => {
        const harness = await (${IMPORT_HARNESS})(file);
        harness.render(body.appendChild(document.createElement('div')), 'shapes', spec);
      }`,
      [HARNESS, { skeletons: ALL_SHAPES }],
    );
    await expect(page.locator('[data-harness="shapes"] [data-shape]')).toHaveCount(4);
    await add(host, 'error', 'It failed');
    const success = await add(host, 'success', 'It worked');
    await success.hover();
    await expect(trackOf(success)).toHaveCount(1);
    await scanAxe(page);
    expect(csp).toStrictEqual([]);
  });
}
