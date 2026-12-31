import { z } from 'zod';
import type { EnumOf, FilterValues, Options } from './list-search.ts';
import { unsafeCast } from './unsafe-cast.ts';

// Search and answer schemas of a table (spec table-pages): a page by number with a total, beside `defineListSearch`.

export interface TableSearchConfig {
  readonly sorts: Options;
  readonly filters: Readonly<Record<string, Options>>;
  readonly pageSize: number;
}

// The `page` of the API input and the `total` of the answer: one schema object each, by which a table is recognised.
export const tablePageParam = z.coerce.number().default(1);
export const tableTotal = z.object({ count: z.number(), more: z.boolean() }).strict().brand<'TableTotal', 'inout'>();

type ApiShape<Config extends TableSearchConfig> = {
  readonly q: z.ZodOptional<z.ZodString>;
  readonly sort: z.ZodDefault<EnumOf<Config['sorts']>>;
  readonly page: typeof tablePageParam;
  readonly limit: z.ZodDefault<z.ZodCoercedNumber>;
} & { readonly [Key in keyof Config['filters']]: z.ZodOptional<EnumOf<Config['filters'][Key]>> };

// Web: the default sort order and page 1 are not in the URL.
export type TableSearchWeb<Config extends TableSearchConfig> = FilterValues<Config> & {
  readonly q?: string;
  readonly sort?: Config['sorts'][number];
  readonly page?: number;
};

export interface TableSearch<Config extends TableSearchConfig> {
  readonly api: z.ZodObject<ApiShape<Config>, z.core.$strict>;
  readonly web: z.ZodType<TableSearchWeb<Config>>;
  readonly defaultSort: Config['sorts'][number];
  readonly pageSize: number;
}

export function defineTableSearch<const Config extends TableSearchConfig>(config: Config): TableSearch<Config> {
  return {
    api: unsafeCast(z.object({}).strict(), 'skeleton without fields'),
    web: unsafeCast(z.object({}), 'skeleton without fields'),
    defaultSort: config.sorts[0],
    pageSize: config.pageSize,
  };
}

export function tablePageSchema<Item extends z.ZodType>(item: Item) {
  return z
    .object({
      items: z.array(item).brand<'TableItems', 'inout'>(),
      page: z.number(),
      pageSize: z.number(),
      total: tableTotal,
    })
    .strict();
}
