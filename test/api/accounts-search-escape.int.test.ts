import { afterAll, afterEach, beforeEach, describe, expect, test } from 'vitest';
import { buildApp } from '../../src/api/app.ts';
import { createServices } from '../../src/api/services.ts';
import { accountContracts } from '../../src/shared/account.ts';
import { RATE_LIMIT_MAX } from '../../src/core/shared/limits.ts';
import { beginTestDb, createPool, type TestDb, type TestUser } from '../../src/core/api/db/testing.ts';
import { APP_ORIGIN, createTestApp, required } from '../auth/harness.ts';

const { accountsListContract } = accountContracts;

// lijstpagina/AC-18 (spec lijstpagina, List query helpers, lesson #662): `%`, `_` and `\` in `q` search literally, no
// wildcard. Against the real database, like accounts-sort.int.test.ts. The test creates the accounts itself and counts
// per `q` how often each of them is in `items`, so an empty list cannot pass.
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

async function list(user: TestUser, q: string) {
  const app = buildApp({
    appOrigin: APP_ORIGIN,
    auth: user.auth,
    withUser: db.withUser,
    services,
    rateLimits: RATE_LIMIT_MAX,
  });
  const response = await app.fetch(new Request(`${APP_ORIGIN}/api/accounts?q=${encodeURIComponent(q)}`));
  expect(response.status).toBe(200);
  return accountsListContract.output.parse(await response.json());
}

const NAMES = ['Search a_b', 'Search axb', 'Search 5%', 'Search 5x', 'Search a\\b'] as const;

// How often each of the five accounts is in `items`, per name.
function countPerName(items: readonly { id: string }[], ids: ReadonlyMap<string, string>): Record<string, number> {
  return Object.fromEntries([...ids].map(([name, id]) => [name, items.filter((item) => item.id === id).length]));
}

async function setup() {
  const admin = await db.asUser('admin', { name: 'Search Admin' });
  const ids = new Map<string, string>();
  for (const name of NAMES) ids.set(name, (await db.asUser('user', { name })).actor.userId);
  return { admin, ids };
}

describe('lijstpagina/AC-18: %, _ and \\ in q are no wildcard', () => {
  test('q=a_b finds only "Search a_b", exactly once', async () => {
    const { admin, ids } = await setup();
    const result = await list(admin, 'a_b');

    expect(countPerName(result.items, ids)).toStrictEqual({
      'Search a_b': 1,
      'Search axb': 0,
      'Search 5%': 0,
      'Search 5x': 0,
      'Search a\\b': 0,
    });
  });

  test('q=5% finds only "Search 5%", exactly once', async () => {
    const { admin, ids } = await setup();
    const result = await list(admin, '5%');

    expect(countPerName(result.items, ids)).toStrictEqual({
      'Search a_b': 0,
      'Search axb': 0,
      'Search 5%': 1,
      'Search 5x': 0,
      'Search a\\b': 0,
    });
  });

  test('q=\\ finds "Search a\\b" exactly once and none of the other four', async () => {
    const { admin, ids } = await setup();
    const result = await list(admin, '\\');

    expect(countPerName(result.items, ids)).toStrictEqual({
      'Search a_b': 0,
      'Search axb': 0,
      'Search 5%': 0,
      'Search 5x': 0,
      'Search a\\b': 1,
    });
  });
});
