import { afterAll, describe, expect, test } from 'vitest';
import { createAccountTestApp, json } from './account-harness.ts';

// Spec eigen-account, AC-15 (ADR 0116, OV-10): /api/me en /api/me/sessions hebben Engelse sleutels; de oude sleutel `naam`
// in PATCH /api/me wordt geweigerd (harde wissel, geen alias). Echte database en Better Auth (`pnpm test:db`).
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

describe('eigen-account: Engelse veldnamen', () => {
  test('eigen-account/AC-15: GET /api/me heeft precies id, name, email, role en twoFactor', async () => {
    const { browser } = await t.account('user', 'Engelse Sleutels');
    const response = await browser.get('/api/me');

    expect(response.status).toBe(200);
    const body = await json(response);
    expect(keysOf(body)).toStrictEqual(['email', 'id', 'name', 'role', 'twoFactor']);
    expect(body).toMatchObject({ name: 'Engelse Sleutels', role: 'user', twoFactor: false });
  });

  test('eigen-account/AC-15: elk item van GET /api/me/sessions heeft precies id, device, createdAt, lastActiveAt en current', async () => {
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

  test('eigen-account/AC-15: PATCH /api/me met { name } slaagt en /api/me toont de nieuwe naam', async () => {
    const { browser } = await t.account('user', 'Oude Naam');
    const response = await t.call(browser, 'PATCH /api/me', { name: 'Nieuwe Naam' });

    expect([response.status, await json(response)]).toStrictEqual([200, null]);
    expect(await json(await browser.get('/api/me'))).toMatchObject({ name: 'Nieuwe Naam' });
  });

  test('eigen-account/AC-15: PATCH /api/me met de oude sleutel { naam }: 400 VALIDATION en de naam blijft', async () => {
    const { browser, userId } = await t.account('user', 'Blijft Staan');
    const response = await t.call(browser, 'PATCH /api/me', { naam: 'Oude Sleutel' });

    expect([response.status, await json(response)]).toMatchObject([400, { code: 'VALIDATION' }]);
    const { rows } = await t.authDb.query<{ name: string }>('select name from "user" where id = $1', [userId]);
    expect(rows[0]?.name).toBe('Blijft Staan');
    expect(await json(await browser.get('/api/me'))).toMatchObject({ name: 'Blijft Staan' });
  });
});
