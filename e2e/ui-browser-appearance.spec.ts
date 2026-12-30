import { expect, test } from '@playwright/test';
import { accountPaths } from '../src/shared/account.ts';

// What the browser draws or moves itself follows the app too: scrollbars and date pickers take the theme (color-scheme),
// and view transitions stop with prefers-reduced-motion. No account needed: the rules hold for the whole document.
for (const theme of ['dark', 'light']) {
  test(`native controls follow the theme of the document: ${theme}`, async ({ page }) => {
    await page.goto(accountPaths.login);
    await page.evaluate(`document.documentElement.setAttribute('data-theme', '${theme}')`);
    await expect(page.locator('html')).toHaveCSS('color-scheme', theme);
  });
}

// The longest animation of a view transition in milliseconds; -Infinity when none ran.
const LONGEST_VIEW_TRANSITION = `(async () => {
  const transition = document.startViewTransition(() => {
    document.body.append(document.createElement('p'));
  });
  await transition.ready;
  const effects = document.getAnimations().map((animation) => animation.effect);
  const own = effects.filter((effect) => effect.pseudoElement?.includes('view-transition'));
  return Math.max(...own.map((effect) => effect.getComputedTiming().duration));
})()`;

test('a view transition moves without a motion preference', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto(accountPaths.login);
  expect(await page.evaluate<number>(LONGEST_VIEW_TRANSITION)).toBeGreaterThan(1);
});

test('a view transition stands still with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(accountPaths.login);
  const longest = await page.evaluate<number>(LONGEST_VIEW_TRANSITION);
  expect(longest).toBeGreaterThan(0);
  expect(longest).toBeLessThanOrEqual(0.01);
});
