import { test } from '@playwright/test';
import { screens } from './screens.ts';
import { clientIpHeaders } from './support/accounts.ts';
import { openScreen } from './support/open-screen.ts';
import { checkScreen } from './support/screen-check.ts';

// Every screen of the table e2e/screens.ts, opened with data and looked at (spec screen-check). An app changes the
// table, not this file.
test.describe.configure({ mode: 'parallel' });

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

/** The name of the pictures: the address without its first slash, `index` for `/`. */
const nameOf = (address: string): string => address.slice(1).replaceAll(/[^a-zA-Z0-9-]/g, '_') || 'index';

for (const address of Object.keys(screens)) {
  test(`screen-check/AC-24: ${address} passes checkScreen`, async ({ page, browser }) => {
    const shows = await openScreen({ screens, address, page, browser });
    await checkScreen(nameOf(address), shows);
  });
}
