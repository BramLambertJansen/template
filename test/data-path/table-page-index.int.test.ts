import { sql } from 'drizzle-orm';
import { pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { describe, expect, test } from 'vitest';
import { tablePage } from '../../src/core/api/db/table-page.ts';
import type { TestUser } from '../../src/core/api/db/testing.ts';
import type { Tx } from '../../src/core/api/db/types.ts';
import { openProbeDb, templateStatements, type ProbeDb } from '../security/fixtures.ts';
import { rowsOf } from '../security/helpers.ts';

// Spec page-buttons, AC-21: a page of a generated table with only the index of the generator's migration, in both sort
// orders. The table is built from that migration template, so a change of the index shows here. Runs via `pnpm test:db`.
const LONG = 120_000;
const TABLE = 'indexed_pages';
const COUNT = 50_000;
const START = Date.parse('2026-01-01T00:00:00Z');

const table = pgTable(TABLE, {
  id: uuid('id').primaryKey(),
  ownerId: text('owner_id').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
});

// The template grants select and delete; the rows of this test set their own time.
const STATEMENTS = [...templateStatements(TABLE), `grant insert (created_at) on public.${TABLE} to app_authenticated`];

async function rowsRead(tx: Tx): Promise<number> {
  const [row] = await rowsOf(
    tx,
    sql`select (coalesce(seq_tup_read, 0) + coalesce(idx_tup_fetch, 0))::int as read
      from pg_catalog.pg_stat_xact_user_tables where relid = ${`public.${TABLE}`}::regclass`,
  );
  return Number(row?.read);
}

// Row n was made n seconds after the start.
async function fill(db: ProbeDb['db'], user: TestUser): Promise<void> {
  await db.withUser(user.actor, async (tx) => {
    await tx.execute(sql`insert into ${sql.identifier(TABLE)} (created_at)
      select timestamptz '2026-01-01 00:00:00+00' + n * interval '1 second' from generate_series(1, ${COUNT}::int) as n`);
    await tx.execute(sql.raw('reset role'));
    await tx.execute(sql.raw(`analyze public.${TABLE}`));
  });
}

const firstPage = (db: ProbeDb['db'], user: TestUser, sort: 'newest' | 'oldest') =>
  db.withUser(user.actor, async (tx) => {
    await tx.execute(sql`set local max_parallel_workers_per_gather = 0`);
    const before = await rowsRead(tx);
    const answer = await tablePage(tx, {
      input: { sort, page: 1, limit: 25 },
      from: table,
      select: { createdAt: table.createdAt },
      where: [],
      orderBy: {
        newest: [{ by: table.createdAt, direction: 'desc' }],
        oldest: [{ by: table.createdAt, direction: 'asc' }],
      },
      key: table.id,
      item: (row) => (row.createdAt.getTime() - START) / 1000,
    });
    return { answer, read: (await rowsRead(tx)) - before };
  });

describe('page-buttons/AC-21: a page with only the index of the generator', { timeout: LONG }, () => {
  test('page-buttons/AC-21: page 1 of 50000 rows reads at most 10026 rows, newest and oldest first', async () => {
    const { db, close } = await openProbeDb(STATEMENTS);
    try {
      const user = await db.asUser('user');
      await fill(db, user);
      const newest = await firstPage(db, user, 'newest');
      const oldest = await firstPage(db, user, 'oldest');
      const indexes = await db.withUser(user.actor, (tx) =>
        rowsOf(
          tx,
          sql`select indexname::text as name from pg_catalog.pg_indexes where tablename = ${TABLE} order by 1`,
        ),
      );

      expect(indexes.map((row) => row.name)).toStrictEqual([`${TABLE}_owner_created_idx`, `${TABLE}_pkey`]);
      expect(newest.answer.items).toStrictEqual(Array.from({ length: 25 }, (_, index) => COUNT - index));
      expect(oldest.answer.items).toStrictEqual(Array.from({ length: 25 }, (_, index) => index + 1));
      for (const [sort, page] of Object.entries({ newest, oldest })) {
        expect(page.answer.total, sort).toStrictEqual({ count: 10_000, more: true });
        // The count alone looks at 10001 rows: a lower number means the counter did not count.
        expect(page.read, sort).toBeGreaterThanOrEqual(10_001);
        expect(page.read, sort).toBeLessThanOrEqual(10_026);
      }
    } finally {
      await close();
    }
  });
});
