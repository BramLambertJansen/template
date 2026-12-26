import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { UserId } from '../../src/core/shared/ids.ts';
import type { Browser } from '../auth/harness.ts';
import { createAccountTestApp } from './account-harness.ts';

// The files part of the export of one's own data (spec privacy, part B: privacy/AC-3 and AC-4), split from
// test/api/me-export.int.test.ts: the exporter belongs to the files feature of the app.
const t = createAccountTestApp();
afterAll(async () => {
  await t.close();
});

const fileRows = z.array(
  z.looseObject({
    naam: z.string(),
    type: z.string(),
    grootte: z.number(),
    status: z.string(),
    aangemaakt: z.string(),
  }),
);

// A user with one finished file, made as the user themselves with the columns app_authenticated may insert.
async function withFile(label: string) {
  const account = await t.account('user', `Files ${label}`);
  const filename = `files-export-${label.toLowerCase()}.pdf`;
  await t.withUser({ userId: UserId.parse(account.userId), sessionStrength: 'password' }, async (tx) => {
    await tx.execute(sql`insert into public.files (filename, content_type, size_bytes, upload_expires_at)
      values (${filename}, 'application/pdf', 2048, now() + interval '1 day')`);
    await tx.execute(sql`update public.files set status = 'ready', upload_expires_at = null, completed_at = now()
      where filename = ${filename}`);
  });
  return { ...account, filename };
}

async function exportOf(browser: Browser) {
  const response = await t.call(browser, 'GET /api/me/export');
  expect(response.status).toBe(200);
  const text = await response.text();
  return { text, body: z.looseObject({ app: z.record(z.string(), z.unknown()) }).parse(JSON.parse(text)) };
}

describe('GET /api/me/export: the files of the user', () => {
  test('privacy/AC-3: without files the export of the files feature is an empty list', async () => {
    const user = await t.account('user', 'No Files');

    const { body } = await exportOf(user.browser);

    expect(body.app['bestanden']).toStrictEqual([]);
  });

  test('privacy/AC-3: the template exporter for files: name, type, size, status and creation time of the own file', async () => {
    const a = await withFile('Chimp');

    const { body } = await exportOf(a.browser);

    const bestanden = fileRows.parse(body.app['bestanden']);
    expect(bestanden).toHaveLength(1);
    expect(bestanden[0]).toMatchObject({ naam: a.filename, type: 'application/pdf', grootte: 2048, status: 'ready' });
  });

  test('privacy/AC-4: each of two users gets only the own file in the export', async () => {
    const a = await withFile('Dolphin');
    const b = await withFile('Squirrel');

    const exportA = await exportOf(a.browser);
    const exportB = await exportOf(b.browser);

    expect(fileRows.parse(exportA.body.app['bestanden']).map((file) => file.naam)).toStrictEqual([a.filename]);
    expect(fileRows.parse(exportB.body.app['bestanden']).map((file) => file.naam)).toStrictEqual([b.filename]);
    expect(exportA.text).not.toContain(b.filename);
    expect(exportB.text).not.toContain(a.filename);
  });
});
