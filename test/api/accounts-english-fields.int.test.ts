import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { createAccountTestApp, json } from './account-harness.ts';

// Spec eigen-account, AC-15 (ADR 0116): the account list and the invitation speak English, keys, filters and values;
// the old names are refused (hard switch, no alias). Real database and Better Auth (`pnpm test:db`).
const t = createAccountTestApp();

// The prefix limits every list to the accounts of this file.
const tag = `fields-${randomUUID().slice(0, 8)}`;
const emailOf = (name: string) => `${tag}-${name}@example.test`;
// Without the prefix: an account made by a test stays out of the lists of the other tests.
const otherEmail = () => `later-${randomUUID()}@example.test`;

const answer = z.object({ items: z.array(z.record(z.string(), z.unknown())) });
const made = z.object({ id: z.string() });

async function mfaAdmin() {
  const admin = await t.account('admin', `${tag} admin`);
  await t.enableTotp(admin.browser);
  return admin;
}
type Admin = Awaited<ReturnType<typeof mfaAdmin>>;

let admin: Admin;
const ids = { active: '', invited: '', blocked: '', deactivated: '' };

async function invite(body: Record<string, string>): Promise<Response> {
  return t.call(admin.browser, 'POST /api/accounts/invite', body);
}

async function items(query = '') {
  const response = await t.call(admin.browser, `GET /api/accounts?q=${tag}${query}`);
  expect(response.status).toBe(200);
  return answer.parse(await json(response)).items;
}

const idsOf = async (query: string) => (await items(query)).map((item) => item.id).sort();

async function expectValidation(response: Response) {
  expect([response.status, await json(response)]).toMatchObject([400, { code: 'VALIDATION' }]);
}

async function accountsWith(email: string): Promise<number> {
  const { rows } = await t.authDb.query('select 1 from "user" where lower(email) = lower($1)', [email]);
  return rows.length;
}

beforeAll(async () => {
  admin = await mfaAdmin();
  const active = await t.account('user', `${tag} active`);
  const blocked = await t.account('user', `${tag} blocked`);
  const deactivated = await t.account('user', `${tag} deactivated`);
  const response = await invite({ name: `${tag} invited`, email: emailOf('invited'), role: 'user' });
  expect(response.status).toBe(200);
  ids.invited = made.parse(await json(response)).id;
  ids.active = active.userId;
  ids.blocked = blocked.userId;
  ids.deactivated = deactivated.userId;
  const block = await t.call(admin.browser, `POST /api/accounts/${ids.blocked}/block`, {});
  const deactivate = await t.call(admin.browser, `POST /api/accounts/${ids.deactivated}/deactivate`, {});
  expect([block.status, deactivate.status]).toStrictEqual([200, 200]);
});
afterAll(async () => {
  await t.close();
});

describe('accounts-english-fields', () => {
  test('accounts-english-fields: GET /api/accounts gives an invited account exactly id, name, email, role, status, createdAt, lastLoginAt, deactivated, blocked and invitation, with status invited and invitation queued', async () => {
    const item = (await items()).find((found) => found.id === ids.invited);

    expect(Object.keys(item ?? {}).sort()).toStrictEqual([
      'blocked',
      'createdAt',
      'deactivated',
      'email',
      'id',
      'invitation',
      'lastLoginAt',
      'name',
      'role',
      'status',
    ]);
    expect(item).toMatchObject({
      name: `${tag} invited`,
      email: emailOf('invited'),
      role: 'user',
      status: 'invited',
      lastLoginAt: null,
      deactivated: false,
      blocked: false,
      invitation: 'queued',
    });
  });

  test.each(['active', 'invited', 'blocked', 'deactivated'] as const)(
    'accounts-english-fields: status %s gives only the accounts in that state',
    async (status) => {
      // The admin of this file is active too.
      const expected = status === 'active' ? [ids.active, admin.userId] : [ids[status]];
      expect(await idsOf(`&status=${status}`)).toStrictEqual(expected.sort());
    },
  );

  test('accounts-english-fields: role=admin gives only admins', async () => {
    expect(await items()).toHaveLength(5);
    expect(await idsOf('&role=admin')).toStrictEqual([admin.userId]);
  });

  test('accounts-english-fields: the old filter name rol gives 400 VALIDATION', async () => {
    await expectValidation(await t.call(admin.browser, 'GET /api/accounts?rol=admin'));
  });

  test.each(['actief', 'uitgenodigd', 'geblokkeerd', 'gedeactiveerd'])(
    'accounts-english-fields: the old status value %s gives 400 VALIDATION',
    async (status) => {
      await expectValidation(await t.call(admin.browser, `GET /api/accounts?status=${status}`));
    },
  );

  test('accounts-english-fields: an invitation with name, email and role makes an account with that name and role', async () => {
    const email = otherEmail();
    const response = await invite({ name: 'Second Admin', email, role: 'admin' });

    expect(response.status).toBe(200);
    const { id } = made.parse(await json(response));
    const found = await t.call(admin.browser, `GET /api/accounts?q=${encodeURIComponent(email)}`);
    expect(answer.parse(await json(found)).items).toMatchObject([{ id, name: 'Second Admin', role: 'admin' }]);
  });

  test.each([
    ['naam', { naam: 'Old Key', role: 'user' }],
    ['rol', { name: 'Old Key', rol: 'user' }],
  ])(
    'accounts-english-fields: an invitation with the old key %s gives 400 VALIDATION and makes no account',
    async (_, body) => {
      const email = otherEmail();
      await expectValidation(await invite({ ...body, email }));
      expect(await accountsWith(email)).toBe(0);
      // The same observer sees the account of the same invitation with the new keys.
      expect((await invite({ name: 'Old Key', email, role: 'user' })).status).toBe(200);
      expect(await accountsWith(email)).toBe(1);
    },
  );
});
