import type { Browser, Locator, Page } from '@playwright/test';

// The table of screens (spec screen-check): runs an entry and judges it. Imports nothing of accounts, because
// e2e/support/accounts.ts throws without the stack.

export type OpenEntry = (session: { readonly page: Page; readonly browser: Browser }) => Promise<Locator>;
export type Screens = Readonly<Record<string, OpenEntry>>;

/** Runs the entry of `address` and returns what it shows, once the browser is on that address. */
export function openScreen(input: {
  readonly screens: Screens;
  readonly address: string;
  readonly page: Page;
  readonly browser: Browser;
}): Promise<Locator> {
  return Promise.reject(new Error(`open-screen: not built yet (${input.address})`));
}
