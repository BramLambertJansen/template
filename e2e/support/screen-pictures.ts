import type { Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import path from 'node:path';

// The pictures of e2e/support/screen-check.ts (spec screen-check): the whole page per width and theme, and one overview
// that a page in the same browser puts together.

export const PICTURES = [
  { width: 375, theme: 'light' },
  { width: 375, theme: 'dark' },
  { width: 1280, theme: 'light' },
  { width: 1280, theme: 'dark' },
] as const;

const LIMIT = 2400;
const GAP = 16;

export interface Shot {
  readonly width: number;
  readonly theme: string;
  readonly image: Buffer;
}

export async function shoot(page: Page, folder: string, what: Omit<Shot, 'image'>): Promise<Shot> {
  const file = path.join(folder, `${String(what.width)}-${what.theme}.png`);
  const image = await page.screenshot({ path: file, fullPage: true, scale: 'css', animations: 'disabled' });
  return { ...what, image };
}

/** Phones at full size, computers at half. The height of a PNG is in bytes 20 to 23. */
const shownWidth = ({ width }: Shot): number => (width < 768 ? width : width / 2);

function frame(name: string, shot: Shot): string {
  const width = shownWidth(shot);
  const cut = shot.image.readUInt32BE(20) * (width / shot.width) > LIMIT;
  const label = `${String(shot.width)} px, ${shot.theme}${cut ? `, cut at ${String(LIMIT)} px` : ''}`;
  return `<figure style="margin:0;width:${String(width)}px"><figcaption>${name}<br>${label}</figcaption><div style="max-height:${String(LIMIT)}px;overflow:hidden"><img style="display:block;width:100%" alt="" src="data:image/png;base64,${shot.image.toString('base64')}"></div></figure>`;
}

export async function overview(page: Page, folder: string, input: { name: string; shots: Shot[] }): Promise<void> {
  const width = input.shots.reduce((sum, shot) => sum + shownWidth(shot) + GAP, GAP);
  const viewer = await page.context().newPage();
  try {
    await viewer.setViewportSize({ width, height: 900 });
    await viewer.setContent(
      `<!doctype html><body style="margin:0;padding:${String(GAP)}px;display:flex;gap:${String(GAP)}px;align-items:flex-start;width:max-content;background:#808080;color:#000;font:14px/18px sans-serif">${input.shots.map((shot) => frame(input.name, shot)).join('')}</body>`,
    );
    await viewer.evaluate('Promise.all([...document.images].map((image) => image.decode()))');
    writeFileSync(path.join(folder, 'overview.png'), await viewer.screenshot({ fullPage: true, scale: 'css' }));
  } finally {
    await viewer.close();
  }
}
