import type { AnyColumn, SQL, Subquery } from 'drizzle-orm';
import type { PgTable, SelectedFields } from 'drizzle-orm/pg-core';
import type { PgViewBase } from 'drizzle-orm/pg-core/view-base';
import type { SelectResultFields } from 'drizzle-orm/query-builders/select.types';
import type { z } from 'zod';
import type { tableTotal } from '../../shared/table-search.ts';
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

export function tablePage<Sort extends string, Select extends SelectedFields, Item>(
  tx: Tx,
  options: TablePageOptions<Sort, Select, Item>,
): Promise<TablePage<Item>> {
  return Promise.reject(new Error('tablePage: not implemented', { cause: { tx, options } }));
}
