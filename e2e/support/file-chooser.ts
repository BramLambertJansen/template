import type { FileChooser, Page } from '@playwright/test';

// De enige plek voor waitForEvent('filechooser') (rail bestandskiezer in eslint.config.js, leerpunt uit PR #1054).
// Playwright zet het onderscheppen van de bestandskiezer pas aan met een los, niet afgewacht bericht zodra er een
// filechooser-luisteraar is. Opent de actie de kiezer eerder, dan opent Chromium een echte kiezer die headless meteen
// annuleert (cancel-event) en blijft het event uit. Een rondgang naar dezelfde pagina na het registreren laat dat bericht
// eerst afhandelen. Gebruik: `const chooser = await armFileChooser(page);` vóór de actie, daarna `await chooser.opened`.
export async function armFileChooser(page: Page): Promise<{ readonly opened: Promise<FileChooser> }> {
  const opened = page.waitForEvent('filechooser');
  await page.evaluate('0');
  return { opened };
}
