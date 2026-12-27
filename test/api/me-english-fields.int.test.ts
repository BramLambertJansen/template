import { afterAll, describe, expect, test } from 'vitest';
import { createAccountTestApp, json } from './account-harness.ts';

// Spec eigen-account, AC-15 (ADR 0116, OV-10): /api/me and /api/me/sessions have English keys; the old key `naam` in
// PATCH /api/me is refused (hard switch, no alias). Real database and Better Auth (`pnpm test:db`).
const t = createAccountTestApp();
afterAll(async () => {
  await t.close();
});

function keysOf(value: unknown): string[] {
  expect(typeof value === 'object' && value !== null && !Array.isArray(value)).toBe(true);
  return typeof value === 'object' && value !== null ? Object.keys(value).sort() : [];
}

function itemsOf(value: unknown): unknown[] {
  const items: unknown = typeof value === 'object' && value !== null && 'items' in value ? value.items : undefined;
  expect(Array.isArray(items)).toBe(true);
  return Array.isArray(items) ? items : [];
}

describe('eigen-account: English field names', () => {
  test('eigen-account/AC-15: GET /api/me has exactly id, name, email, role, twoFactor and staySignedIn', async () => {
    const { browser } = await t.account('user', 'Engelse Sleutels');
    const response = await browser.get('/api/me');

    expect(response.status).toBe(200);
    const body = await json(response);
    // Spec stay-signed-in adds staySignedIn to this answer.
    expect(keysOf(body)).toStrictEqual(['email', 'id', 'name', 'role', 'staySignedIn', 'twoFactor']);
    expect(body).toMatchObject({ name: 'Engelse Sleutels', role: 'user', twoFactor: false, staySignedIn: false });
  });

  test('eigen-account/AC-15: every item of GET /api/me/sessions has exactly id, device, createdAt, lastActiveAt and current', async () => {
    const { browser, email } = await t.account('user');
    await t.signIn(email);
    const response = await t.call(browser, 'GET /api/me/sessions');

    expect(response.status).toBe(200);
    const items = itemsOf(await json(response));
    expect(items).toHaveLength(2);
    for (const item of items) {
      expect(keysOf(item)).toStrictEqual(['createdAt', 'current', 'device', 'id', 'lastActiveAt']);
    }
  });

  test('eigen-account/AC-15: PATCH /api/me with { name } succeeds and /api/me shows the new name', async () => {
    const { browser } = await t.account('user', 'Old Name');
    const response = await t.call(browser, 'PATCH /api/me', { name: 'New Name' });

    expect([response.status, await json(response)]).toStrictEqual([200, null]);
    expect(await json(await browser.get('/api/me'))).toMatchObject({ name: 'New Name' });
  });

  test('eigen-account/AC-15: PATCH /api/me with the old key { naam }: 400 VALIDATION and the name stays', async () => {
    const { browser, userId } = await t.account('user', 'Stays Put');
    const response = await t.call(browser, 'PATCH /api/me', { naam: 'Old Key' });

    expect([response.status, await json(response)]).toMatchObject([400, { code: 'VALIDATION' }]);
    const { rows } = await t.authDb.query<{ name: string }>('select name from "user" where id = $1', [userId]);
    expect(rows[0]?.name).toBe('Stays Put');
    expect(await json(await browser.get('/api/me'))).toMatchObject({ name: 'Stays Put' });
  });
});
