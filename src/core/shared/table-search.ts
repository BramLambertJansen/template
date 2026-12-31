import { z } from 'zod';
import { MAX_TABLE_ROWS } from './limits.ts';
import {
  limitField,
  searchShapes,
  withoutUndefined,
  type EnumOf,
  type FilterValues,
  type Options,
} from './list-search.ts';
import { unsafeCast } from './unsafe-cast.ts';

// Search and answer schemas of a table (spec table-pages): a page by number with a total, beside `defineListSearch`.

export interface TableSearchConfig {
  readonly sorts: Options;
  readonly filters: Readonly<Record<string, Options>>;
  readonly pageSize: number;
}

// The `page` of the API input and the `total` of the answer: one schema object each, by which a table is recognised.
export const tablePageParam = z.coerce.number().int().min(1).max(MAX_TABLE_ROWS).default(1);
export const tableTotal = z
  .object({ count: z.number().int().min(0).max(MAX_TABLE_ROWS), more: z.boolean() })
  .strict()
  .brand<'TableTotal', 'inout'>();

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

const RESERVED_KEYS = ['q', 'sort', 'cursor', 'limit', 'page'];

export function defineTableSearch<const Config extends TableSearchConfig>(config: Config): TableSearch<Config> {
  const defaultSort = config.sorts[0];
  const shapes = searchShapes('defineTableSearch', config, RESERVED_KEYS);
  const limit = limitField(config.pageSize, 'defineTableSearch');
  const api = z
    .object({ ...shapes.api, page: tablePageParam, limit })
    .strict()
    .overwrite(withoutUndefined);
  const web = z.object({ ...shapes.web, page: tablePageParam.catch(1) }).transform((values) =>
    withoutUndefined({
      ...values,
      sort: values.sort === defaultSort ? undefined : values.sort,
      page: values.page === 1 ? undefined : values.page,
    }),
  );
  return {
    api: unsafeCast(api, 'the schema is built from the config; the type describes the same schema'),
    web: unsafeCast(web, 'the schema is built from the config; the types follow that config'),
    defaultSort,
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

export type TableAnswer = z.output<ReturnType<typeof tablePageSchema<z.ZodType>>>;
