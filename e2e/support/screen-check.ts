import { errors, test, type CDPSession, type Locator, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { axeViolations } from './axe.ts';
import { MEASURE } from './screen-measure.ts';
import { overview, PICTURES, shoot, type Shot } from './screen-pictures.ts';

// One call that looks at a screen as "accessible and responsive by default" asks (spec screen-check). Works on any page.

const WIDTHS = [320, 375, 768, 1280] as const;
const THEMES = ['light', 'dark'] as const;
const HEIGHT = 900;
const EXTRA_TIME = 90_000;
const NORMAL_TEXT = { standard: 16, fixed: 13 };
const LARGE_TEXT = { standard: 32, fixed: 26 };

interface Fault {
  readonly key: string;
  readonly text: string;
  /** Of the same fault in more combinations the heaviest one is shown. */
  readonly weight: number;
  /** How many elements it stands for, when the page counted them. */
  readonly count?: number;
}

interface Run {
  readonly page: Page;
  readonly shows: Locator;
  readonly text: CDPSession;
  readonly faults: Map<string, { fault: Fault; count: number; readonly where: Set<string> }>;
}

interface Look {
  readonly width: number;
  readonly theme?: 'light' | 'dark';
  readonly large?: boolean;
}

const placeOf = ({ width, theme, large }: Look): string =>
  `${String(width)} px${theme === 'dark' ? ', dark' : ''}${large === true ? ', text 200 %' : ''}`;

function record(run: Run, look: Look, found: readonly Fault[]): void {
  for (const fault of found) {
    const known = run.faults.get(fault.key) ?? { fault, count: 1, where: new Set<string>() };
    if (fault.weight > known.fault.weight) known.fault = fault;
    known.count = Math.max(known.count, fault.count ?? 1);
    known.where.add(placeOf(look));
    run.faults.set(fault.key, known);
  }
}

const linesOf = (run: Run): string =>
  [...run.faults.values()]
    .map(({ fault, count, where }) => {
      const many = count > 1 ? ` (${String(count)} elements)` : '';
      return `- ${fault.text}${many} (${[...where].join('; ')})`;
    })
    .join('\n');

// Two frames, so that what listens to the size has drawn again.
const settle = (page: Page): Promise<unknown> =>
  page.evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');

async function setLook(run: Run, { width, theme = 'light', large = false }: Look): Promise<void> {
  await run.text.send('Page.setFontSizes', { fontSizes: large ? LARGE_TEXT : NORMAL_TEXT });
  await run.page.setViewportSize({ width, height: HEIGHT });
  await run.page.evaluate(`document.documentElement.setAttribute('data-theme', '${theme}')`);
  await settle(run.page);
}

/** Sets the combination and says when what the screen must show is not there. */
async function open(run: Run, look: Look): Promise<void> {
  await setLook(run, look);
  try {
    await run.shows.waitFor({ state: 'visible', timeout: 1000 });
  } catch (error) {
    if (!(error instanceof errors.TimeoutError)) throw error;
    const text = 'gone: what the screen must show is not visible';
    record(run, look, [{ key: text, text, weight: 0 }]);
  }
}

async function takePictures(run: Run, name: string, folder: string): Promise<void> {
  const shots: Shot[] = [];
  for (const picture of PICTURES) {
    await open(run, picture);
    shots.push(await shoot(run.page, folder, picture));
  }
  await overview(run.page, folder, { name, shots });
}

async function scanAll(run: Run): Promise<void> {
  for (const width of WIDTHS) {
    for (const theme of THEMES) {
      await open(run, { width, theme });
      const violations = await axeViolations(run.page);
      const found = violations.flatMap(({ rule, elements }) =>
        elements.map((element) => ({ key: `axe ${rule} ${element}`, text: `axe: ${rule}: ${element}`, weight: 0 })),
      );
      record(run, { width, theme }, found);
    }
  }
}

async function measureLayout(run: Run): Promise<void> {
  for (const width of WIDTHS) {
    // Half the width with normal text is what text at 200 % is held against.
    await setLook(run, { width: Math.round(width / 2) });
    await run.page.evaluate('window.__screenCheck.remember()');
    for (const large of [false, true]) {
      await open(run, { width, large });
      record(run, { width, large }, await run.page.evaluate<Fault[]>(`window.__screenCheck.layout(${String(large)})`));
    }
  }
}

async function measureFocus(run: Run): Promise<void> {
  for (const width of WIDTHS) {
    for (const large of [false, true]) {
      await open(run, { width, large });
      record(run, { width, large }, await run.page.evaluate<Fault[]>('window.__screenCheck.focus()'));
    }
  }
}

/** Remembers width, theme and text size, and returns how to put them back. */
async function wayBack(run: Run): Promise<() => Promise<void>> {
  const viewport = run.page.viewportSize();
  const theme = await run.page.evaluate<string | null>("document.documentElement.getAttribute('data-theme')");
  return async () => {
    await run.text.send('Page.setFontSizes', { fontSizes: NORMAL_TEXT });
    if (viewport !== null) await run.page.setViewportSize(viewport);
    await run.page.evaluate(
      theme === null
        ? "document.documentElement.removeAttribute('data-theme')"
        : `document.documentElement.setAttribute('data-theme', ${JSON.stringify(theme)})`,
    );
    await run.page.evaluate('window.__screenCheck.showSwitcher()');
    await run.text.detach();
  };
}

/** Runs the four steps, then puts the page back. */
async function lookAt(run: Run, name: string, folder: string): Promise<void> {
  const restore = await wayBack(run);
  await run.page.evaluate(MEASURE);
  await run.page.evaluate('window.__screenCheck.hideSwitcher()');
  try {
    await takePictures(run, name, folder);
    await scanAll(run);
    await measureLayout(run);
    await measureFocus(run);
  } catch (error) {
    // The first error counts: what broke the check often breaks the way back too.
    await restore().catch(() => undefined);
    throw error;
  }
  await restore();
}

/** Under `checkScreen`: the same check with a folder of its own for the pictures. */
export async function inspectScreen(input: {
  readonly name: string;
  readonly shows: Locator;
  readonly folder: string;
}): Promise<void> {
  const { name, shows } = input;
  if (!/^[\w-]+$/.test(name)) throw new Error(`screen-check: "${name}" may hold only letters, digits, - and _`);
  const folder = path.join(input.folder, name);
  mkdirSync(folder, { recursive: true });
  const page = shows.page();
  const run: Run = { page, shows, text: await page.context().newCDPSession(page), faults: new Map() };
  try {
    await lookAt(run, name, folder);
  } catch (error) {
    if (run.faults.size === 0) throw error;
    const why = error instanceof Error ? error.message : String(error);
    const found = `faults found until then:\n${linesOf(run)}`;
    throw new Error(`screen-check: ${name} stopped: ${why}\n${found}`, { cause: error });
  }
  if (run.faults.size === 0) return;
  throw new Error(`screen-check: ${name} has ${String(run.faults.size)} faults\n${linesOf(run)}`);
}

export async function checkScreen(name: string, shows: Locator): Promise<void> {
  const info = test.info();
  info.setTimeout(info.timeout + EXTRA_TIME);
  await inspectScreen({ name, shows, folder: path.join(info.project.outputDir, 'screens') });
}
