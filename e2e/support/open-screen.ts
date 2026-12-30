import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';

// The table of screens (spec screen-check): runs an entry and judges it. Imports nothing of accounts, because
// e2e/support/accounts.ts throws without the stack.

export type OpenEntry = (session: { readonly page: Page; readonly browser: Browser }) => Promise<Locator>;
export type Screens = Readonly<Record<string, OpenEntry>>;

const SILENCERS = new Set(['skip', 'fixme', 'fail']);

/** One part of an address of the router as a pattern, with its leading slash. */
function part(segment: string): string {
  const literal = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // `$id`, `{$id}.pdf`, `{-$lang}` and `$`: text before, "-" for optional, the name, text after.
  const found = /^(?:\$(\w*)|([^{]*)\{(-?)\$(\w*)\}(.*))$/.exec(segment);
  if (found === null) return `/${literal(segment)}`;
  const [, bare, before = '', optional = '', braced, after = ''] = found;
  if ((bare ?? braced) === '') return `(?:/${literal(before)}.*${literal(after)})?`;
  const value = `/${literal(before)}[^/]+${literal(after)}`;
  return optional === '' ? value : `(?:${value})?`;
}

function fits(key: string, address: string): boolean {
  const pattern = key.split(/\//).filter(Boolean).map(part).join('');
  return new RegExp(`^(?:${pattern})/?$`).test(address);
}

/** Never the query in a message: it can carry a token, and the log of CI is read by others. */
const pathOf = (page: Page): string => new URL(page.url()).pathname;

async function judge(screens: Screens, key: string, shows: Locator): Promise<void> {
  await expect(shows, `open-screen: ${key} shows nothing at ${pathOf(shows.page())}`).toBeVisible();
  const address = decodeURI(pathOf(shows.page()));
  const another = address !== key && !address.includes('$') && address in screens;
  if (!fits(key, address) || another)
    throw new Error(`open-screen: the entry ${key} arrived at ${address}, which is not its address`);
}

/** Runs the entry and fails when it skipped the test or marked it as expected to fail, also when it caught that. */
async function unsilenced(key: string, run: () => Promise<Locator>): Promise<Locator> {
  const info = test.info();
  const before = info.annotations.length;
  const silenced = () => info.annotations.slice(before).some(({ type }) => SILENCERS.has(type));
  try {
    const shows = await run();
    if (!silenced()) return shows;
  } catch (error) {
    if (!silenced()) throw error;
  }
  // Otherwise the runner reports this failure as skipped or as expected.
  info.expectedStatus = 'passed';
  throw new Error(`open-screen: the entry ${key} may not skip the test or expect it to fail`);
}

/** Runs the entry of `address` and returns what it shows, once the browser is on that address. */
export async function openScreen(input: {
  readonly screens: Screens;
  readonly address: string;
  readonly page: Page;
  readonly browser: Browser;
}): Promise<Locator> {
  const { screens, address: key, page, browser } = input;
  const entry = screens[key];
  if (entry === undefined) throw new Error(`open-screen: there is no entry for ${key}`);
  const shows = await unsilenced(key, () => entry({ page, browser }));
  if (shows.page() !== page)
    throw new Error(`open-screen: the entry ${key} returns a locator of another page than ${pathOf(page)}`);
  await judge(screens, key, shows);
  return shows;
}
