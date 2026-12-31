import { eq, ilike, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import { integer, pgTable, primaryKey, text, uuid } from 'drizzle-orm/pg-core';
import { describe, expect, test } from 'vitest';
import { tablePage } from '../../src/core/api/db/table-page.ts';
import type { TestUser } from '../../src/core/api/db/testing.ts';
import type { Tx } from '../../src/core/api/db/types.ts';
import { containsPattern } from '../../src/core/api/route/list-query.ts';
import { AssertionError } from '../../src/core/shared/assert.ts';
import { openProbeDb, templateStatements, type ProbeDb } from '../security/fixtures.ts';
import { rowsOf } from '../security/helpers.ts';

// Spec table-pages, AC-6 to AC-12: tablePage on the real database, on tables of its own with the RLS of the generator,
// each test in a transaction that rolls back. Runs only via `pnpm test:db`.
const LONG = 120_000;
// Names the helper does not use for its own subqueries.
const TABLE = 'paged_rows';
const KINDS = 'paged_kinds';

const rows = pgTable(TABLE, {
  id: uuid('id').primaryKey(),
  ownerId: text('owner_id').notNull(),
  label: text('label').notNull(),
  rank: integer('rank'),
  kind: text('kind').notNull(),
  grp: text('grp').notNull(),
  // The names the helper's own total could have (spec table-pages): an app may have columns so called.
  count: integer('count').notNull(),
  page: integer('page').notNull(),
});
const kinds = pgTable(KINDS, { id: uuid('id').primaryKey(), grp: text('grp').notNull() });

const STATEMENTS = [
  ...templateStatements(TABLE),
  `alter table public.${TABLE} add column label text not null default '', add column rank integer,
    add column kind text not null default 'x', add column grp text not null default 'in',
    add column count integer not null default 0, add column page integer not null default 0`,
  `grant insert (id, label, rank, kind, grp, count, page) on public.${TABLE} to app_authenticated`,
  ...templateStatements(KINDS),
  `alter table public.${KINDS} add column grp text not null`,
  `grant insert (grp) on public.${KINDS} to app_authenticated`,
];

interface Probe {
  readonly db: ProbeDb['db'];
  readonly A: TestUser;
  readonly B: TestUser;
}

async function withTables<T>(work: (probe: Probe) => Promise<T>): Promise<T> {
  const { db, close } = await openProbeDb(STATEMENTS);
  try {
    return await work({ db, A: await db.asUser('user'), B: await db.asUser('user') });
  } finally {
    await close();
  }
}

const inTx = <T>(probe: Probe, work: (tx: Tx) => Promise<T>, user: TestUser = probe.A): Promise<T> =>
  probe.db.withUser(user.actor, work);

const idOf = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

interface NewRow {
  readonly n: number;
  readonly rank?: number | null;
  readonly label?: string;
  readonly kind?: string;
  readonly grp?: string;
}

async function insert(probe: Probe, list: readonly NewRow[], user: TestUser = probe.A): Promise<void> {
  await inTx(
    probe,
    async (tx) => {
      for (const { n, rank = n, label = `row ${String(n)}`, kind = 'x', grp = 'in' } of list) {
        await tx.execute(
          sql`insert into ${sql.identifier(TABLE)} (id, label, rank, kind, grp)
            values (${idOf(n)}::uuid, ${label}, ${rank}, ${kind}, ${grp})`,
        );
      }
    },
    user,
  );
}

// Rows 1 to `count` (or `from` to `count`) with rank = number.
const generate = (probe: Probe, count: number, from = 1): Promise<unknown> =>
  inTx(probe, (tx) =>
    tx.execute(sql`insert into ${sql.identifier(TABLE)} (label, rank)
      select 'row ' || n, n from generate_series(${from}::int, ${count}::int) as n`),
  );

type Sort = 'up' | 'down' | 'mixed' | 'key';

interface Asked {
  readonly page: number;
  readonly limit: number;
  readonly sort?: Sort;
  readonly where?: readonly (SQL | undefined)[];
}

const ORDERS = {
  up: [{ by: rows.rank, direction: 'asc' }],
  down: [{ by: rows.rank, direction: 'desc' }],
  mixed: [
    { by: rows.kind, direction: 'asc' },
    { by: rows.rank, direction: 'desc' },
  ],
  key: [{ by: rows.id, direction: 'desc' }],
} as const;

const read = (tx: Tx, { page, limit, sort = 'up', where = [] }: Asked) =>
  tablePage(tx, {
    input: { sort, page, limit },
    from: rows,
    select: { id: rows.id, rank: rows.rank },
    where,
    orderBy: ORDERS,
    key: rows.id,
    item: (row) => ({ id: row.id, rank: row.rank }),
  });

const ask = (probe: Probe, asked: Asked, user: TestUser = probe.A) => inTx(probe, (tx) => read(tx, asked), user);

// Every page up to the last one, as the numbers of the rows; the totals of all pages.
async function allPages(probe: Probe, asked: Omit<Asked, 'page'>) {
  const pages: number[][] = [];
  const totals: { count: number; more: boolean }[] = [];
  for (let page = 1; page <= 10; page += 1) {
    const answer = await ask(probe, { ...asked, page });
    if (answer.page !== page || answer.items.length === 0) break;
    pages.push(answer.items.map((item) => Number(item.id.slice(-12))));
    totals.push(answer.total);
  }
  return { pages, totals };
}

// ---------------------------------------------------------------------------------------------------------------------
// AC-6: the order, with equal and empty values.
// ---------------------------------------------------------------------------------------------------------------------
const MIXED_RANKS: readonly NewRow[] = [
  { n: 4, rank: 2 },
  { n: 6, rank: null },
  { n: 2, rank: 1 },
  { n: 7, rank: 2 },
  { n: 3, rank: null },
  { n: 5, rank: 1 },
  { n: 1, rank: 2 },
];
const SEVEN = { count: 7, more: false };

describe('table-pages/AC-6: every row once, in the order asked, the key last', { timeout: LONG }, () => {
  test('table-pages/AC-6: ascending, the key ascending after it and the empty values last', async () => {
    const { pages, totals } = await withTables(async (probe) => {
      await insert(probe, MIXED_RANKS);
      return allPages(probe, { limit: 2, sort: 'up' });
    });

    expect(pages).toStrictEqual([[2, 5], [1, 4], [7, 3], [6]]);
    expect(totals).toStrictEqual([SEVEN, SEVEN, SEVEN, SEVEN]);
  });

  test('table-pages/AC-6: descending, the key descending after it and the empty values first', async () => {
    const { pages, totals } = await withTables(async (probe) => {
      await insert(probe, MIXED_RANKS);
      return allPages(probe, { limit: 2, sort: 'down' });
    });

    expect(pages).toStrictEqual([[6, 3], [7, 4], [1, 5], [2]]);
    expect(totals).toStrictEqual([SEVEN, SEVEN, SEVEN, SEVEN]);
  });

  test('table-pages/AC-6: the key takes the direction of the last column named', async () => {
    const { pages } = await withTables(async (probe) => {
      await insert(probe, [
        { n: 1, kind: 'b', rank: 1 },
        { n: 2, kind: 'a', rank: 1 },
        { n: 3, kind: 'a', rank: 1 },
        { n: 4, kind: 'a', rank: 2 },
      ]);
      return allPages(probe, { limit: 3, sort: 'mixed' });
    });

    expect(pages).toStrictEqual([[4, 3, 2], [1]]);
  });

  test('table-pages/AC-6: a sort order that names the key itself keeps its own direction', async () => {
    const { pages } = await withTables(async (probe) => {
      await insert(probe, [{ n: 2 }, { n: 3 }, { n: 1 }]);
      return allPages(probe, { limit: 2, sort: 'key' });
    });

    expect(pages).toStrictEqual([[3, 2], [1]]);
  });
});

// Every page number asked of rows 1 to 3, two per page, with the fields `count` (10 x n) and `page` (100 x n).
async function namedPages(probe: Probe, source: 'table' | 'subquery') {
  for (const n of [1, 2, 3]) {
    await inTx(probe, (tx) =>
      tx.execute(sql`insert into ${sql.identifier(TABLE)} (id, rank, count, page)
        values (${idOf(n)}::uuid, ${n}, ${10 * n}, ${100 * n})`),
    );
  }
  const answers = [];
  for (const page of [1, 2, 10_000]) {
    answers.push(
      await inTx(probe, (tx) => {
        const columns = { id: rows.id, rank: rows.rank, count: rows.count, page: rows.page };
        // In the subquery the two are expressions under those names, which a query names without a table.
        const sub = tx
          .select({
            id: rows.id,
            rank: rows.rank,
            count: sql<number>`${rows.count}`.as('count'),
            page: sql<number>`${rows.page}`.as('page'),
          })
          .from(rows)
          .as('named');
        const { id, rank, count, page: named } = source === 'table' ? columns : sub;
        return tablePage(tx, {
          input: { sort: 'up', page, limit: 2 },
          from: source === 'table' ? rows : sub,
          select: { count, page: named },
          where: [],
          orderBy: { up: [{ by: rank, direction: 'asc' }] },
          key: id,
          item: (row) => ({ count: row.count, page: row.page }),
        });
      }),
    );
  }
  return answers;
}

describe('table-pages/AC-6: selected fields named count and page', { timeout: LONG }, () => {
  test.each(['table', 'subquery'] as const)(
    'table-pages/AC-6: of a %s, the rows keep their values and the answer its own page and total',
    async (source) => {
      const answers = await withTables((probe) => namedPages(probe, source));
      const total = { count: 3, more: false };
      const first = {
        items: [
          { count: 10, page: 100 },
          { count: 20, page: 200 },
        ],
        page: 1,
        pageSize: 2,
        total,
      };
      const second = { items: [{ count: 30, page: 300 }], page: 2, pageSize: 2, total };

      expect(answers).toStrictEqual([first, second, second]);
    },
  );
});

// ---------------------------------------------------------------------------------------------------------------------
// AC-7: the page that does not exist.
// ---------------------------------------------------------------------------------------------------------------------
describe('table-pages/AC-7: a page after the last one', { timeout: LONG }, () => {
  test('table-pages/AC-7: of 5 rows with 2 per page, page 3 gives the last row and every later page that same answer', async () => {
    const [third, fourth, highest] = await withTables(async (probe) => {
      await insert(probe, [{ n: 1 }, { n: 2 }, { n: 3 }, { n: 4 }, { n: 5 }]);
      return [
        await ask(probe, { page: 3, limit: 2 }),
        await ask(probe, { page: 4, limit: 2 }),
        await ask(probe, { page: 10_000, limit: 2 }),
      ];
    });
    const last = { items: [{ id: idOf(5), rank: 5 }], page: 3, pageSize: 2, total: { count: 5, more: false } };

    expect(third).toStrictEqual(last);
    expect(fourth).toStrictEqual(last);
    expect(highest).toStrictEqual(last);
  });

  test('table-pages/AC-7: without any match every page gives no items, page 1 and a total of 0', async () => {
    const answers = await withTables(async (probe) => {
      await insert(probe, [{ n: 1 }]);
      const where = [eq(rows.label, 'no such row')];
      expect((await ask(probe, { page: 1, limit: 2 })).total.count).toBe(1);
      return [
        await ask(probe, { page: 1, limit: 2, where }),
        await ask(probe, { page: 3, limit: 2, where }),
        await ask(probe, { page: 10_000, limit: 2, where }),
      ];
    });
    const none = { items: [], page: 1, pageSize: 2, total: { count: 0, more: false } };

    expect(answers).toStrictEqual([none, none, none]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// AC-8: the highest count and the last row one can page to.
// ---------------------------------------------------------------------------------------------------------------------
const ranksOf = (answer: { readonly items: readonly { readonly rank: number | null }[] }): (number | null)[] =>
  answer.items.map((item) => item.rank);

describe('table-pages/AC-8: the count stops at 10000', { timeout: LONG }, () => {
  test('table-pages/AC-8: exactly 10000 rows are counted as such, one more as "more than", and no page gives a later row', async () => {
    await withTables(async (probe) => {
      await generate(probe, 10_000);
      const exact = await ask(probe, { page: 1, limit: 30, where: [undefined] });
      expect(exact.total).toStrictEqual({ count: 10_000, more: false });

      await generate(probe, 10_001, 10_001);
      const more = await ask(probe, { page: 334, limit: 30 });
      const tenRows = Array.from({ length: 10 }, (_, index) => 9991 + index);

      expect(more.total).toStrictEqual({ count: 10_000, more: true });
      expect(more.page).toBe(334);
      expect(ranksOf(more)).toStrictEqual(tenRows);
      for (const page of [335, 10_000]) {
        const later = await ask(probe, { page, limit: 30 });
        expect(later.page).toBe(334);
        expect(ranksOf(later)).toStrictEqual(tenRows);
      }
    });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// AC-9: search, filter and a join in `from` count as they select.
// ---------------------------------------------------------------------------------------------------------------------
// Every combination of: apple in the label or not, kind x or y, a group that the join knows or not.
const COMBINED: readonly NewRow[] = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({
  n,
  label: n <= 4 ? `apple ${String(n)}` : `pear ${String(n)}`,
  kind: [1, 2, 5, 6].includes(n) ? 'x' : 'y',
  grp: n % 2 === 1 ? 'in' : 'out',
}));

type Condition = 'search' | 'filter' | 'join';

async function selected(probe: Probe, used: readonly Condition[]) {
  const ids: number[] = [];
  const counts: number[] = [];
  for (let page = 1; page <= 10; page += 1) {
    const answer = await inTx(probe, (tx) => {
      const columns = { id: rows.id, label: rows.label, kind: rows.kind, rank: rows.rank };
      const plain = tx.select(columns).from(rows);
      const joined = tx.select(columns).from(rows).innerJoin(kinds, eq(rows.grp, kinds.grp));
      const source = (used.includes('join') ? joined : plain).as('source');
      return tablePage(tx, {
        input: { sort: 'up', page, limit: 3 },
        from: source,
        select: { id: source.id },
        where: [
          used.includes('search') ? ilike(source.label, containsPattern('apple')) : undefined,
          used.includes('filter') ? eq(source.kind, 'x') : undefined,
        ],
        orderBy: { up: [{ by: source.rank, direction: 'asc' }] },
        key: source.id,
        item: (row) => Number(row.id.slice(-12)),
      });
    });
    counts.push(answer.total.count);
    if (answer.page !== page) break;
    ids.push(...answer.items);
  }
  return { ids, counts: [...new Set(counts)] };
}

describe('table-pages/AC-9: the total is the number of rows over all pages', { timeout: LONG }, () => {
  test.each<[string, Condition[], number[]]>([
    ['a search', ['search'], [1, 2, 3, 4]],
    ['a filter', ['filter'], [1, 2, 5, 6]],
    ['a join in from', ['join'], [1, 3, 5, 7]],
    ['search, filter and join together', ['search', 'filter', 'join'], [1]],
  ])('table-pages/AC-9: with %s', async (_name, used, expected) => {
    const outcome = await withTables(async (probe) => {
      await insert(probe, COMBINED);
      await inTx(probe, (tx) => tx.execute(sql`insert into ${sql.identifier(KINDS)} (grp) values ('in')`));
      return selected(probe, used);
    });

    expect(outcome.ids).toStrictEqual(expected);
    expect(outcome.counts).toStrictEqual([expected.length]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// AC-10: the key of a table is its primary key of one column.
// ---------------------------------------------------------------------------------------------------------------------
const unique = pgTable(TABLE, {
  id: uuid('id').primaryKey(),
  label: text('label').notNull().unique(),
  kind: text('kind').notNull(),
});
const composite = pgTable(TABLE, { id: uuid('id').notNull(), kind: text('kind').notNull() }, (table) => [
  primaryKey({ columns: [table.id, table.kind] }),
]);

interface Keyed {
  readonly from: typeof unique | typeof composite;
  readonly key: AnyColumn | SQL;
}

const readKeyed = (tx: Tx, { from, key }: Keyed) =>
  tablePage(tx, {
    input: { sort: 'up', page: 1, limit: 2 },
    from,
    select: { id: from.id },
    where: [],
    orderBy: { up: [{ by: from.kind, direction: 'asc' }] },
    key,
    item: (row) => row,
  });

describe('table-pages/AC-10: a key that is not the primary key of the table', { timeout: LONG }, () => {
  test.each<[string, Keyed]>([
    ['a unique column', { from: unique, key: unique.label }],
    ['a plain column', { from: unique, key: unique.kind }],
    ['one column of a composite key', { from: composite, key: composite.id }],
    ['an expression', { from: unique, key: sql`id` }],
    ['the primary key of another table', { from: unique, key: kinds.id }],
  ])('table-pages/AC-10: %s fails before a query is sent', async (_name, keyed) => {
    await withTables(async (probe) => {
      // The transaction is aborted on purpose: a query that is sent now fails as a database error, not as an assert.
      const work = async (tx: Tx) => {
        await expect(tx.execute(sql`select 1 / 0`)).rejects.toThrow();
        await readKeyed(tx, keyed);
      };

      await expect(inTx(probe, work)).rejects.toThrow(AssertionError);
    });
  });

  test('table-pages/AC-10: the primary key of one column of the table is accepted', async () => {
    const answer = await withTables(async (probe) => {
      await insert(probe, [{ n: 1 }]);
      return inTx(probe, (tx) => readKeyed(tx, { from: unique, key: unique.id }));
    });

    expect(answer.items).toStrictEqual([{ id: idOf(1) }]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// AC-11: RLS is the floor for rows and total.
// ---------------------------------------------------------------------------------------------------------------------
describe('table-pages/AC-11: without any owner condition', { timeout: LONG }, () => {
  test('table-pages/AC-11: each of two users gets the rows and the total of the own rows only', async () => {
    const [ofA, ofB] = await withTables(async (probe) => {
      await insert(probe, [{ n: 1 }, { n: 2 }, { n: 3 }]);
      await insert(probe, [{ n: 4 }, { n: 5 }], probe.B);
      return [await ask(probe, { page: 1, limit: 10 }), await ask(probe, { page: 1, limit: 10 }, probe.B)];
    });

    expect(ofA.total).toStrictEqual({ count: 3, more: false });
    expect(ranksOf(ofA)).toStrictEqual([1, 2, 3]);
    expect(ofB.total).toStrictEqual({ count: 2, more: false });
    expect(ranksOf(ofB)).toStrictEqual([4, 5]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// AC-12: the rows the database reads.
// ---------------------------------------------------------------------------------------------------------------------
async function rowsRead(tx: Tx): Promise<number> {
  const [row] = await rowsOf(
    tx,
    sql`select (coalesce(seq_tup_read, 0) + coalesce(idx_tup_fetch, 0))::int as read
      from pg_catalog.pg_stat_xact_user_tables where relid = ${`public.${TABLE}`}::regclass`,
  );
  return Number(row?.read);
}

async function readByOneCall(probe: Probe, page: number) {
  return inTx(probe, async (tx) => {
    await tx.execute(sql`set local max_parallel_workers_per_gather = 0`);
    const before = await rowsRead(tx);
    const answer = await read(tx, { page, limit: 25 });
    return { answer, read: (await rowsRead(tx)) - before };
  });
}

async function largeTable(probe: Probe): Promise<void> {
  await generate(probe, 50_000);
  await inTx(probe, async (tx) => {
    await tx.execute(sql.raw('reset role'));
    await tx.execute(sql.raw(`create index on public.${TABLE} (owner_id, rank, id)`));
    await tx.execute(sql.raw(`analyze public.${TABLE}`));
  });
}

describe('table-pages/AC-12: what a page of a large table costs', { timeout: LONG }, () => {
  test('table-pages/AC-12: page 1 reads at most 10026 rows and page 10000 at most 20001, of 50000', async () => {
    const [first, last] = await withTables(async (probe) => {
      await largeTable(probe);
      return [await readByOneCall(probe, 1), await readByOneCall(probe, 10_000)];
    });

    expect(first.answer.total).toStrictEqual({ count: 10_000, more: true });
    expect(ranksOf(first.answer)).toStrictEqual(Array.from({ length: 25 }, (_, index) => index + 1));
    // The count alone looks at 10001 rows: a lower number means the counter did not count.
    expect(first.read).toBeGreaterThanOrEqual(10_001);
    expect(first.read).toBeLessThanOrEqual(10_026);
    expect(last.answer.page).toBe(400);
    expect(last.read).toBeGreaterThanOrEqual(10_001);
    expect(last.read).toBeLessThanOrEqual(20_001);
  });
});
