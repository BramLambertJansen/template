import { expect, test } from '@playwright/test';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { signIn } from './support/eigen-account.ts';

// Spec text-link/AC-6: in de echte browser is TextLink een aanraakdoel van minstens 44 px (R-UI-06) en rekt hij niet uit
// in een flex-kolom. jsdom berekent geen layout; daarom meet deze test met boundingBox.
for (const width of [375, 1280]) {
  test(`text-link/AC-6: TextLink is minstens 44 px hoog en rekt niet uit op ${String(width)} px`, async ({
    page,
    context,
  }) => {
    await context.setExtraHTTPHeaders(clientIpHeaders());
    await page.setViewportSize({ width, height: 900 });
    await signIn(page, await createAccount('admin', { totp: true }));
    await page.goto('/design-system?vak=acties');
    const section = page.locator('#example-text-link');
    const link = section.getByRole('link', { name: 'Naar Mijn account', exact: true });
    await expect(link).toBeVisible();
    // De directe ouder is de flexkolom (Stack) van het voorbeeld in text-link-example.tsx; daarin zou een link zonder
    // self-start over de volle breedte uitrekken. Krijgt het voorbeeld een extra wrapper, pas dan deze locator aan.
    const kolom = link.locator('..');
    await expect(kolom).toHaveClass(/flex-col/);
    const [box, column] = await Promise.all([link.boundingBox(), kolom.boundingBox()]);
    if (box === null || column === null) throw new Error('Link en vak moeten zichtbaar zijn.');
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeLessThan(column.width);
  });
}
