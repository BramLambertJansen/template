import { and, asc, Column, desc, gt, is, sql, type AnyColumn, type SQL, type Subquery } from 'drizzle-orm';
import { PgTable, type SelectedFields, type SelectedFieldsFlat } from 'drizzle-orm/pg-core';
import type { PgViewBase } from 'drizzle-orm/pg-core/view-base';
import type { SelectResultFields } from 'drizzle-orm/query-builders/select.types';
import type { z } from 'zod';
import { assert } from '../../shared/assert.ts';
import { MAX_TABLE_ROWS } from '../../shared/limits.ts';
import { tableTotal } from '../../shared/table-search.ts';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import type { Tx } from './types.ts';

// The rows and the total of one page of a table (spec table-pages). Only the `tx` it gets: no pool, no connection.

export interface OrderColumn {
  readonly by: AnyColumn | SQL;
  readonly direction: 'asc' | 'desc';
}

export interface TablePageOptions<Sort extends string, Select extends SelectedFields, Item> {
  readonly input: { readonly sort: Sort; readonly page: number; readonly limit: number };
  readonly from: PgTable | PgViewBase | Subquery | SQL;
  readonly select: Select;
  readonly where: readonly (SQL | undefined)[];
  readonly orderBy: Readonly<Record<NoInfer<Sort>, readonly [OrderColumn, ...OrderColumn[]]>>;
  readonly key: AnyColumn | SQL;
  readonly item: (row: SelectResultFields<Select>) => Item;
}

export interface TablePage<Item> {
  readonly items: Item[] & z.core.$brand<'TableItems'>;
  readonly page: number;
  readonly pageSize: number;
  readonly total: z.output<typeof tableTotal>;
}

// The columns of the sort order, with `key` as last in the direction of the last column named.
function orderOf<Sort extends string, Select extends SelectedFields, Item>({
  input,
  orderBy,
  key,
}: TablePageOptions<Sort, Select, Item>): SQL[] {
  const columns = orderBy[input.sort];
  const { direction } = columns.at(-1) ?? columns[0];
  const all = columns.some((column) => column.by === key) ? columns : [...columns, { by: key, direction }];
  return all.map((column) => (column.direction === 'asc' ? asc(column.by) : desc(column.by)));
}

// One statement, so that rows and total come from the same moment: the count with the page that exists, and the rows up
// to that page, numbered in the order asked. `from` and `where` go into both; there is no other place for a condition.
function pageQuery<Sort extends string, Select extends SelectedFields, Item>(
  tx: Tx,
  options: TablePageOptions<Sort, Select, Item>,
) {
  const { from } = options;
  const { page, limit } = options.input;
  // Widened: the query builder cannot type the fields of a generic `select` through a subquery.
  const select: SelectedFields = options.select;
  const where = and(...options.where);
  const order = orderOf(options);
  const matches = tx
    .select({ one: sql`1`.as('one') })
    .from(from)
    .where(where)
    .limit(MAX_TABLE_ROWS + 1)
    .as('table_page_matches');
  const lastPage = sql`greatest((least(count(*), ${MAX_TABLE_ROWS}::int) + ${limit}::int - 1) / ${limit}::int, 1)`;
  const total = tx
    .select({
      // Own names: the outer query names them without a table, beside the columns of `select`.
      count: sql<number>`count(*)::int`.as('table_page_count'),
      page: sql<number>`least(${page}::int, ${lastPage})::int`.as('table_page_number'),
    })
    .from(matches)
    .as('table_page_total');
  const position = sql<number>`row_number() over (order by ${sql.join(order, sql`, `)})::int`;
  // The limit is a value, not an expression, so that the planner knows it.
  const numbered = tx
    .select({ ...select, tablePagePosition: position.as('table_page_position') })
    .from(from)
    .where(where)
    .orderBy(...order)
    .limit(Math.min(page * limit, MAX_TABLE_ROWS))
    .as('table_page_rows');
  const row = unsafeCast<SelectedFieldsFlat>(
    Object.fromEntries(Object.keys(select).map((name): [string, unknown] => [name, Reflect.get(numbered, name)])),
    'a subquery gives a field under every name of its select',
  );
  return tx
    .select({ row, page: total.page, count: total.count })
    .from(total)
    .innerJoin(numbered, gt(numbered.tablePagePosition, sql`(${total.page} - 1) * ${limit}::int`))
    .orderBy(asc(numbered.tablePagePosition))
    .limit(limit);
}

export async function tablePage<Sort extends string, Select extends SelectedFields, Item>(
  tx: Tx,
  options: TablePageOptions<Sort, Select, Item>,
): Promise<TablePage<Item>> {
  const { from, key, item } = options;
  assert(
    !is(from, PgTable) || (is(key, Column) && key.table === from && key.primary),
    'tablePage: the key of a table must be its own primary key of one column',
  );
  const found = await pageQuery(tx, options);
  // No rows means that nothing matches.
  const { page, count } = found[0] ?? { page: 1, count: 0 };
  return {
    items: unsafeCast<TablePage<Item>['items']>(
      found.map(({ row }) => item(unsafeCast(row, 'drizzle maps the fields of select as its own result type says'))),
      'only this helper makes the items of a table, one per row it read',
    ),
    page,
    pageSize: options.input.limit,
    total: tableTotal.parse({ count: Math.min(count, MAX_TABLE_ROWS), more: count > MAX_TABLE_ROWS }),
  };
}
