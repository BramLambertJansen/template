import type { Page, TestInfo } from '@playwright/test';

// UX screenshots for the reviewer in UX mode (spec ontwerp-overnemen, `.claude/agents/reviewer.md`). Per width a
// screenshot of the whole page as `ux-<naam>-<breedte>.png` in the output folder of the test (in the runner under
// `.runner-output/test-results/`). No baseline comparison; afterwards the viewport is back as it was.
const BREEDTES = [375, 1280] as const;
const HOOGTE = 900;

export async function uxScreenshot(page: Page, testInfo: TestInfo, naam: string): Promise<string[]> {
  const origineel = page.viewportSize();
  const paden: string[] = [];
  try {
    for (const breedte of BREEDTES) {
      await page.setViewportSize({ width: breedte, height: HOOGTE });
      const pad = testInfo.outputPath(`ux-${naam}-${String(breedte)}.png`);
      await page.screenshot({ path: pad, fullPage: true });
      paden.push(pad);
    }
  } finally {
    if (origineel !== null) await page.setViewportSize(origineel);
  }
  return paden;
}
