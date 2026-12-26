import { afterAll, describe, expect, test } from 'vitest';
import { createAccountTestApp } from '../api/account-harness.ts';

// Spec idle-sign-out, "One setting": a server with an idle time of 1800 s, on the real database (`pnpm test:db`).
const IDLE = 1800;
const t = createAccountTestApp({ sessionIdleSeconds: IDLE });
afterAll(async () => {
  await t.close();
});

async function sessionTimes(userId: string) {
  const { rows } = await t.authDb.query<{ updatedAt: Date; expiresAt: Date }>(
    'select "updatedAt", "expiresAt" from session where "userId" = $1',
    [userId],
  );
  expect(rows).toHaveLength(1);
  const [row] = rows;
  if (row === undefined) throw new Error('test session missing');
  return row;
}

// The session as a server at 1800 s wrote it, when it last extended it `ago` seconds back.
async function lastExtended(userId: string, ago: number) {
  await t.authDb.query(
    `update session set "updatedAt" = now() - make_interval(secs => $2), "expiresAt" = now() + make_interval(secs => $3)
       where "userId" = $1`,
    [userId, ago, IDLE - ago],
  );
  return sessionTimes(userId);
}

const secondsFromNow = (moment: Date) => (moment.getTime() - Date.now()) / 1000;

function expectFullIdleTime(expiresAt: Date): void {
  expect(secondsFromNow(expiresAt)).toBeGreaterThan(IDLE - 15);
  expect(secondsFromNow(expiresAt)).toBeLessThanOrEqual(IDLE + 5);
}

describe('a session at an idle time of 1800 s', () => {
  test('idle-sign-out/AC-6: last extended 160 s ago: GET /api/me moves expiresAt to 1800 s from now and the cookie gets Max-Age=1800', async () => {
    const { browser, userId } = await t.account('user');
    await lastExtended(userId, 160);

    const response = await browser.get('/api/me');

    expect(response.status).toBe(200);
    expectFullIdleTime((await sessionTimes(userId)).expiresAt);
    const cookie = response.headers.getSetCookie().find((line) => line.startsWith('__Host-auth.session_token='));
    expect(cookie).toMatch(/;\s*Max-Age=1800(;|$)/i);
  });

  test('idle-sign-out/AC-7: last extended 100 s ago: GET /api/me leaves expiresAt as it was', async () => {
    const { browser, userId } = await t.account('user');
    const before = await lastExtended(userId, 100);

    const response = await browser.get('/api/me');

    expect(response.status).toBe(200);
    expect((await sessionTimes(userId)).expiresAt).toStrictEqual(before.expiresAt);
  });

  test('idle-sign-out/AC-8: last extended 1801 s ago: GET /api/me gives 401 UNAUTHENTICATED', async () => {
    const { browser, userId } = await t.account('user');
    // Both times shifted from what the server itself wrote at sign-in, so its own idle time decides.
    await t.authDb.query(
      `update session set "updatedAt" = "updatedAt" - interval '1801 seconds',
         "expiresAt" = "expiresAt" - interval '1801 seconds' where "userId" = $1`,
      [userId],
    );

    const response = await browser.get('/api/me');

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: 'UNAUTHENTICATED' });
  });

  test('idle-sign-out/AC-9: extended each time it is due, it stays usable with createdAt 6 days ago', async () => {
    const { browser, userId } = await t.account('user');
    await t.authDb.query(`update session set "createdAt" = now() - interval '6 days' where "userId" = $1`, [userId]);

    for (let round = 0; round < 3; round += 1) {
      await lastExtended(userId, 1700);

      const response = await browser.get('/api/me');

      expect(response.status).toBe(200);
      expectFullIdleTime((await sessionTimes(userId)).expiresAt);
    }
  });
});
