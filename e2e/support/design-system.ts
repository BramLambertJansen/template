import { expect, type Page } from '@playwright/test';
import { copy } from '../../src/web/copy/ui.ts';

// Opens /design-system with this search part and waits for the heading in force: an app can give the page its own title.
export async function openDesignSystem(page: Page, search = ''): Promise<void> {
  await page.goto(`/design-system${search}`);
  await expect(page.getByRole('heading', { level: 1, name: copy.designSystem.title, exact: true })).toBeVisible();
}
