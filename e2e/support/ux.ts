import type { Page, TestInfo } from '@playwright/test';

// UX screenshots for the reviewer in UX mode (spec ontwerp-overnemen, `.claude/agents/reviewer.md`). Per width a
// screenshot of the whole page as `ux-<name>-<breedte>.png` in the output folder of the test (in the runner under
// `.runner-output/test-results/`). No baseline comparison; afterwards the viewport is back as it was.
const WIDTHS = [375, 1280] as const;
const HEIGHT = 900;

export async function uxScreenshot(page: Page, testInfo: TestInfo, name: string): Promise<string[]> {
  const original = page.viewportSize();
  const paths: string[] = [];
  try {
    for (const width of WIDTHS) {
      await page.setViewportSize({ width: width, height: HEIGHT });
      const path = testInfo.outputPath(`ux-${name}-${String(width)}.png`);
      await page.screenshot({ path: path, fullPage: true });
      paths.push(path);
    }
  } finally {
    if (original !== null) await page.setViewportSize(original);
  }
  return paths;
}
