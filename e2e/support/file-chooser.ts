import type { FileChooser, Page } from '@playwright/test';

// The only place for waitForEvent('filechooser') (rail bestandskiezer in eslint.config.js, lesson from PR #1054).
// With the first filechooser listener Playwright turns on interception of the file chooser, but does not wait for it.
// That interception is active in the page before a next key press or click is not guaranteed: if the action opens the
// chooser earlier, Chromium opens a real chooser that headless cancels at once (cancel event) and the event never comes
// (locally 6 out of 40 times). A round trip to the same page waits until interception is active (0 out of 40). For
// a file field in the main frame. Usage: `const chooser = await armFileChooser(page);` before the action, then
// `await chooser.opened`.
export async function armFileChooser(page: Page): Promise<{ readonly opened: Promise<FileChooser> }> {
  const opened = page.waitForEvent('filechooser');
  // If the round trip fails or the caller never awaits `opened`, there is no stray unhandled rejection.
  opened.catch(() => undefined);
  await page.evaluate('0');
  return { opened };
}
