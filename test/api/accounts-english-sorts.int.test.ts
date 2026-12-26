import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeEach, describe, expect, test } from 'vitest';
import { buildApp } from '../../src/api/app.ts';
import { createServices } from '../../src/api/services.ts';
import { encodeCursor } from '../../src/core/shared/cursor.ts';
import { RATE_LIMIT_MAX } from '../../src/core/shared/limits.ts';
import { accountContracts } from '../../src/shared/account.ts';
import { beginTestDb, createPool, type TestDb, type TestUser } from '../../src/core/api/db/testing.ts';
import { APP_ORIGIN, createTestApp, required } from '../auth/harness.ts';

const { accountsListContract, accountsSearch } = accountContracts;

// Spec lijstpagina: English sort values (AC-24) and a cursor that belongs to one sort (AC-7). Against the real database.
const { auth, pool: apiPool } = createTestApp();
const services = createServices(auth);
const pool = createPool(required('MIGRATOR_DATABASE_URL'));
afterAll(async () => {
  await Promise.all([pool.end(), apiPool.end()]);
});

let db: TestDb;
beforeEach(async () => {
  db = await beginTestDb(pool);
});
afterEach(async () => {
  await db.rollback();
});

async function request(user: TestUser, query: string) {
  const app = buildApp({
    appOrigin: APP_ORIGIN,
    auth: user.auth,
    withUser: db.withUser,
    services,
    rateLimits: RATE_LIMIT_MAX,
  });
  return app.fetch(new Request(`${APP_ORIGIN}/api/accounts?${query}`));
}

async function list(user: TestUser, query: string) {
  const response = await request(user, query);
  expect(response.status).toBe(200);
  return accountsListContract.output.parse(await response.json());
}

async function expectValidation(user: TestUser, query: string) {
  const response = await request(user, query);
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ code: 'VALIDATION' });
}

describe('lijstpagina/AC-24: English sort values newest, oldest, name-asc, name-desc', () => {
  test('lijstpagina/AC-24: name-asc and name-desc order the accounts by name', async () => {
    const admin = await db.asUser('admin', { name: 'Test Admin' });
    // A unique prefix: q also matches e-mail addresses and rows of other test files.
    const prefix = `sort-${randomUUID()}`;
    for (const name of ['Bravo', 'Alfa', 'Charlie']) await db.asUser('user', { name: `${prefix} ${name}` });

    const ascending = await list(admin, `q=${prefix}&sort=name-asc`);
    expect(ascending.items.map((item) => item.naam)).toStrictEqual([
      `${prefix} Alfa`,
      `${prefix} Bravo`,
      `${prefix} Charlie`,
    ]);
    const descending = await list(admin, `q=${prefix}&sort=name-desc`);
    expect(descending.items.map((item) => item.naam)).toStrictEqual([
      `${prefix} Charlie`,
      `${prefix} Bravo`,
      `${prefix} Alfa`,
    ]);
  });

  test.each(['newest', 'oldest'])('lijstpagina/AC-24: sort=%s gives 200', async (sort) => {
    const admin = await db.asUser('admin', { name: 'Test Admin' });
    await list(admin, `sort=${sort}`);
  });

  test.each(['nieuwste', 'oudste', 'naam-az', 'naam-za'])(
    'lijstpagina/AC-24: the old value sort=%s gives 400 VALIDATION',
    async (sort) => {
      const admin = await db.asUser('admin', { name: 'Test Admin' });
      await expectValidation(admin, `sort=${sort}`);
    },
  );

  test('lijstpagina/AC-24: a cursor with an old sort value gives VALIDATION', async () => {
    const admin = await db.asUser('admin', { name: 'Test Admin' });
    const id = randomUUID();
    // Control: the same key under the new sort name is a valid cursor, so the old sort name causes the VALIDATION.
    const valid = accountsSearch.encodeCursor('newest', ['2026-01-01T12:00:00.000Z', id]);
    await list(admin, `sort=newest&cursor=${encodeURIComponent(valid)}`);
    const cursor = encodeCursor(['nieuwste', '2026-01-01T12:00:00.000Z', id]);
    await expectValidation(admin, `sort=newest&cursor=${encodeURIComponent(cursor)}`);
  });

  test('lijstpagina/AC-24: the web schema drops an old sort value', () => {
    expect(accountsSearch.web.parse({ sort: 'naam-az' })).not.toHaveProperty('sort');
  });
});

describe('lijstpagina/AC-7: a cursor belongs to one sort', () => {
  test('lijstpagina/AC-7: a newest cursor sent with sort=name-asc gives 400 VALIDATION', async () => {
    const admin = await db.asUser('admin', { name: 'Test Admin' });
    const cursor = accountsSearch.encodeCursor('newest', ['2026-01-01T12:00:00.000Z', randomUUID()]);
    await list(admin, `sort=newest&cursor=${encodeURIComponent(cursor)}`);
    await expectValidation(admin, `sort=name-asc&cursor=${encodeURIComponent(cursor)}`);
  });
});
