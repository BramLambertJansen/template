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

// The fields of `select` under the same names, read from a subquery that selects them.
function fieldsOf(subquery: object, select: SelectedFields): SelectedFieldsFlat {
  return unsafeCast<SelectedFieldsFlat>(
    Object.fromEntries(Object.keys(select).map((name): [string, unknown] => [name, Reflect.get(subquery, name)])),
    'a subquery gives a field under every name of its select',
  );
}

// The rows up to the page asked for, numbered in the order asked. The order and the limit stand in a subquery of their
// own: under a window PostgreSQL does not see the limit, and sorts every matching row when no index gives the order.
// `over ()` numbers the rows as that subquery gives them: the limit keeps it a subquery of its own, and the level above
// it has no join, grouping or sort that could move a row. To order here again made a page near the last row slower.
function numberedRows<Sort extends string, Select extends SelectedFields, Item>(
  tx: Tx,
  options: TablePageOptions<Sort, Select, Item>,
) {
  const { page, limit } = options.input;
  // Widened: the query builder cannot type the fields of a generic `select` through a subquery.
  const select: SelectedFields = options.select;
  // The limit is a value, not an expression, so that the planner knows it.
  const ordered = tx
    .select(select)
    .from(options.from)
    .where(and(...options.where))
    .orderBy(...orderOf(options))
    .limit(Math.min(page * limit, MAX_TABLE_ROWS))
    .as('table_page_ordered');
  const position = sql<number>`row_number() over ()::int`;
  return tx
    .select({ ...fieldsOf(ordered, select), tablePagePosition: position.as('table_page_position') })
    .from(ordered)
    .as('table_page_rows');
}

// One statement, so that rows and total come from the same moment: the count with the page that exists, and the numbered
// rows up to that page. `from` and `where` go into both; there is no other place for a condition.
function pageQuery<Sort extends string, Select extends SelectedFields, Item>(
  tx: Tx,
  options: TablePageOptions<Sort, Select, Item>,
) {
  const { from } = options;
  const { page, limit } = options.input;
  const where = and(...options.where);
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
  const numbered = numberedRows(tx, options);
  return tx
    .select({ row: fieldsOf(numbered, options.select), page: total.page, count: total.count })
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
