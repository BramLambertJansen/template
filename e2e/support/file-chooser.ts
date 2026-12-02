import type { FileChooser, Page } from '@playwright/test';

// De enige plek voor waitForEvent('filechooser') (rail bestandskiezer in eslint.config.js, leerpunt uit PR #1054).
// Met de eerste filechooser-luisteraar zet Playwright het onderscheppen van de bestandskiezer aan, maar wacht daar niet op.
// Dat het onderscheppen in de pagina actief is vóór een volgende toets of klik, is niet gegarandeerd: opent de actie de
// kiezer eerder, dan opent Chromium een echte kiezer die headless meteen annuleert (cancel-event) en blijft het event uit
// (lokaal 6 van 40 keer). Een rondgang naar dezelfde pagina wacht tot het onderscheppen actief is (0 van 40). Geldt voor
// een bestandsveld in het hoofdframe. Gebruik: `const chooser = await armFileChooser(page);` vóór de actie, daarna
// `await chooser.opened`.
export async function armFileChooser(page: Page): Promise<{ readonly opened: Promise<FileChooser> }> {
  const opened = page.waitForEvent('filechooser');
  // Faalt de rondgang of wacht de aanroeper nooit op `opened`, dan geen losse onafgehandelde rejection.
  opened.catch(() => undefined);
  await page.evaluate('0');
  return { opened };
}
