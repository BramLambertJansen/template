import { expect, test } from '@playwright/test';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { signIn } from './support/eigen-account.ts';

// Spec text-link/AC-6: in the real browser TextLink is a touch target of at least 44 px (R-UI-06) and does not stretch
// in a flex column. jsdom computes no layout; so this test measures with boundingBox.
for (const width of [375, 1280]) {
  test(`text-link/AC-6: TextLink is at least 44 px high and does not stretch at ${String(width)} px`, async ({
    page,
    context,
  }) => {
    await context.setExtraHTTPHeaders(clientIpHeaders());
    await page.setViewportSize({ width, height: 900 });
    await signIn(page, await createAccount('admin', { totp: true }));
    await page.goto('/design-system?vak=acties');
    const section = page.locator('#example-text-link');
    const link = section.getByRole('link', { name: 'Go to My account', exact: true });
    await expect(link).toBeVisible();
    // The direct parent is the flex column (Stack) of the example in text-link-example.tsx; in it a link without
    // self-start would stretch over the full width. If the example gets an extra wrapper, adjust this locator.
    const parent = link.locator('..');
    await expect(parent).toHaveClass(/flex-col/);
    const [box, column] = await Promise.all([link.boundingBox(), parent.boundingBox()]);
    if (box === null || column === null) throw new Error('Link and box must be visible.');
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeLessThan(column.width);
  });
}
