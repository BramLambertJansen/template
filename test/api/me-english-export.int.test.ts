import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { createAccountTestApp } from './account-harness.ts';

// Export of one's own data in format 2 (spec privacy, part D: privacy/AC-27), against the real database and Better Auth
// (`pnpm test:db`). The keys are written out by hand from "Data changes"; the response is read with a local schema.
const t = createAccountTestApp();
afterAll(async () => {
  await t.close();
});

const object = z.record(z.string(), z.unknown());
const answer = z.looseObject({
  core: z.looseObject({
    account: object,
    sessions: z.array(object),
    mails: z.array(object),
    audit: z.array(object),
  }),
});

const keys = (value: unknown): string[] => Object.keys(object.parse(value)).sort();

describe('privacy/AC-27: GET /api/me/export in format 2', () => {
  test('privacy/AC-27: exactly format, createdAt, core and app, format 2, and in core exactly the keys of part D', async () => {
    const user = await t.account('user', 'English Export');
    await t.migrator.query(`insert into app.mail_outbox (kind, user_id) values ('core.password_reset', $1)`, [
      user.userId,
    ]);

    const response = await t.call(user.browser, 'GET /api/me/export');

    expect(response.status).toBe(200);
    const body = object.parse(await response.json());
    expect(keys(body)).toStrictEqual(['app', 'core', 'createdAt', 'format']);
    expect(body['format']).toBe(2);
    expect(Number.isNaN(Date.parse(z.string().parse(body['createdAt'])))).toBe(false);
    expect(keys(body['core'])).toStrictEqual(['account', 'audit', 'mails', 'sessions']);
    const { core } = answer.parse(body);
    expect(keys(core.account)).toStrictEqual(['createdAt', 'email', 'id', 'lastLoginAt', 'name', 'role']);
    expect(core.account).toMatchObject({ id: user.userId, email: user.email, name: 'English Export', role: 'user' });
    // The session of the sign-in, the mail above and the core.role.assign row of the creation of the account.
    expect(core.sessions.length).toBeGreaterThanOrEqual(1);
    expect(core.mails.length).toBeGreaterThanOrEqual(1);
    expect(core.audit.length).toBeGreaterThanOrEqual(1);
    for (const session of core.sessions) expect(keys(session)).toStrictEqual(['createdAt', 'userAgent']);
    for (const mail of core.mails) expect(keys(mail)).toStrictEqual(['createdAt', 'kind', 'status']);
    for (const row of core.audit) {
      expect(keys(row)).toStrictEqual(['action', 'actor', 'at', 'details', 'targetId', 'targetType']);
    }
  });
});
