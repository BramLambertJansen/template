import { expect, test } from '@playwright/test';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { signIn } from './support/eigen-account.ts';
import { coreTexts } from './support/language.ts';

// Spec stappenformulier AC-17: a long step title wraps in the progress list and step heading, without page overflow.
// The example has short titles; so the test puts a long title into the rendered list and heading in the real browser.
// One word wider than the screen (break-words) plus ordinary words (wrapping on spaces).
const longTitle = `${'Registrationdetailsverificationoverview'.repeat(2)} with a long explanation`;

// Runs in the browser; e2e has no DOM types, so the element comes in as unknown.
function setText(element: unknown, text: string) {
  if (typeof element === 'object' && element !== null && 'textContent' in element) element.textContent = text;
}

test('stappenformulier/AC-17 long step title wraps without overflow at 375 px', async ({ page, context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
  await page.setViewportSize({ width: 375, height: 900 });
  await signIn(page, await createAccount('admin', { totp: true }));
  await page.goto('/design-system?vak=patronen');
  const wizard = page.getByRole('region', { name: 'Multi-step form' });
  const heading = wizard.getByRole('heading', { name: coreTexts.wizardStepHeading(1, 3, 'Details') });
  await expect(heading).toBeVisible();
  const title = wizard.getByRole('list', { name: 'Registration progress' }).getByText('Details', { exact: true });
  // The locators search by text and no longer find the element after the text change; hence handles up front.
  const titleHandle = await title.elementHandle();
  const headingHandle = await heading.elementHandle();
  const before = await titleHandle.boundingBox();
  await titleHandle.evaluate(setText, longTitle);
  await headingHandle.evaluate(setText, coreTexts.wizardStepHeading(1, 3, longTitle));
  const after = await titleHandle.boundingBox();
  const head = await headingHandle.boundingBox();
  expect(before).not.toBeNull();
  expect(after).not.toBeNull();
  expect(head).not.toBeNull();
  if (before === null || after === null || head === null) return;
  expect(after.height).toBeGreaterThan(before.height);
  expect(after.x + after.width).toBeLessThanOrEqual(375);
  expect(head.x + head.width).toBeLessThanOrEqual(375);
  expect(await page.evaluate<number>('document.documentElement.scrollWidth - window.innerWidth')).toBeLessThanOrEqual(
    0,
  );
});
