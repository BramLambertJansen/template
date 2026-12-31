import { z } from 'zod';
import { assert } from './assert.ts';
import { encodeCursor, maxCursorLength } from './cursor.ts';
import { MAX_CURSOR_LENGTH, MAX_PAGE_SIZE, MAX_SEARCH_LENGTH } from './limits.ts';
import { unsafeCast } from './unsafe-cast.ts';

// Shared search schema for list pages (spec lijstpagina): one definition, strict for the API (invalid → VALIDATION) and
// with `.catch()` per field for `validateSearch` (invalid → default value, no error page).
export type Options = readonly [string, ...string[]];

// Per sort order the maximum UTF-16 length of each key part after the sort name (spec lijstpagina, key budget, lesson #444).
type KeyLengths = readonly [number, ...number[]];

export interface ListSearchConfig {
  readonly sorts: Options;
  readonly filters: Readonly<Record<string, Options>>;
  readonly cursorKeys: Readonly<Record<string, KeyLengths>>;
  // Optional (spec suite-volgt-contract): with `pageSize` (an integer from 1 to MAX_PAGE_SIZE) the API accepts `limit` from
  // 1 to pageSize, default pageSize. Without it `limit` stays an unknown field (VALIDATION).
  readonly pageSize?: number;
}

// Exactly one entry per sort order: a missing or extra key is a type error.
type CheckedConfig<Config extends ListSearchConfig> = Config & {
  readonly cursorKeys: { readonly [Sort in Config['sorts'][number]]: KeyLengths } & {
    readonly [Key in Exclude<keyof Config['cursorKeys'], Config['sorts'][number]>]: never;
  };
};

export type EnumOf<Values extends Options> = z.ZodEnum<{ [Value in Values[number]]: Value }>;

// The API input is a real `ZodObject` (strict), so `defineContract` accepts it as input.
type ApiShape<Config extends ListSearchConfig> = {
  readonly q: z.ZodOptional<z.ZodString>;
  readonly sort: z.ZodDefault<EnumOf<Config['sorts']>>;
  readonly cursor: z.ZodOptional<z.ZodString>;
} & { readonly [Key in keyof Config['filters']]: z.ZodOptional<EnumOf<Config['filters'][Key]>> } & LimitShape<Config>;

// `limit` exists only in the API schema of a config with `pageSize`; the web schema never gets it (not in the URL).
type LimitShape<Config extends ListSearchConfig> = Config extends { readonly pageSize: number }
  ? { readonly limit: z.ZodDefault<z.ZodCoercedNumber> }
  : unknown;

export type FilterValues<Config extends Pick<ListSearchConfig, 'filters'>> = {
  readonly [Key in keyof Config['filters']]?: Config['filters'][Key][number];
};

// Web: the default sort order is not in the URL.
export type ListSearchWeb<Config extends ListSearchConfig> = FilterValues<Config> & {
  readonly q?: string;
  readonly sort?: Config['sorts'][number];
};

export interface ListSearch<Config extends ListSearchConfig> {
  readonly api: z.ZodObject<ApiShape<Config>, z.core.$strict>;
  readonly web: z.ZodType<ListSearchWeb<Config>>;
  readonly defaultSort: Config['sorts'][number];
  readonly cursorKeys: Config['cursorKeys'];
  // The page size from the config, or `undefined` without `pageSize`: handler and tests read the same value.
  readonly pageSize: number | undefined;
  // Cursor from the sort key; the number of parts follows `cursorKeys` (otherwise AssertionError → INTERNAL_ERROR).
  readonly encodeCursor: (sort: Config['sorts'][number], parts: readonly string[]) => string;
}

const RESERVED_KEYS = ['q', 'sort', 'cursor', 'limit'];

export function withoutUndefined<Values extends Record<string, unknown>>(values: Values): Values {
  return unsafeCast(
    Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined)),
    'only keys with the value undefined are dropped',
  );
}

// Trimmed, empty = gone. The web drops invalid search text through `.catch()`.
export const query = z
  .string()
  .trim()
  .max(MAX_SEARCH_LENGTH)
  .refine((value) => !value.includes('\u0000'), 'Search text must not contain NUL')
  .transform((value) => (value === '' ? undefined : value));

// TanStack Router reads `2026` as a number and `true` as a boolean; shared URLs must keep their text values.
export function webValue(value: unknown): unknown {
  return typeof value === 'number' || typeof value === 'boolean' ? String(value) : value;
}

export const webQuery = z.preprocess(webValue, query);

// Refuses, when the contract loads, a sort order whose cursor can grow longer than MAX_CURSOR_LENGTH, so that this does
// not first surface in production as an INTERNAL_ERROR from `encodeCursor` (spec lijstpagina/AC-13, AC-14).
function checkCursorKeys(sorts: Options, cursorKeys: unknown): ReadonlyMap<string, number> {
  if (typeof cursorKeys !== 'object' || cursorKeys === null) throw new Error('defineListSearch: cursorKeys is missing');
  const entries = new Map<string, unknown>(Object.entries(cursorKeys));
  const extra = [...entries.keys()].find((key) => !sorts.includes(key));
  if (extra !== undefined) throw new Error(`defineListSearch: cursorKeys.${extra} is not a sort order`);
  const parts = new Map<string, number>();
  for (const sort of sorts) {
    const lengths = entries.get(sort);
    if (!Array.isArray(lengths) || lengths.length === 0) {
      throw new Error(`defineListSearch: cursorKeys.${sort} is missing or empty`);
    }
    if (!lengths.every((length) => Number.isInteger(length) && Number(length) >= 0)) {
      throw new Error(`defineListSearch: cursorKeys.${sort} holds a length that is not an integer ≥ 0`);
    }
    const budget = maxCursorLength([sort.length, ...lengths.map(Number)]);
    if (budget > MAX_CURSOR_LENGTH) {
      throw new Error(
        `defineListSearch: the cursor of sort order '${sort}' can become ${String(budget)} characters, more than MAX_CURSOR_LENGTH (${String(MAX_CURSOR_LENGTH)})`,
      );
    }
    parts.set(sort, lengths.length);
  }
  return parts;
}

// The `limit` field of the API schema. An invalid `pageSize` throws when the contract loads; `caller` names who refused.
export function limitField(pageSize: unknown, caller: string): z.ZodDefault<z.ZodCoercedNumber> {
  if (typeof pageSize !== 'number' || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > MAX_PAGE_SIZE) {
    const got = typeof pageSize === 'number' ? String(pageSize) : `a ${typeof pageSize}`;
    throw new Error(
      `${caller}: pageSize must be an integer from 1 to MAX_PAGE_SIZE (${String(MAX_PAGE_SIZE)}), got ${got}`,
    );
  }
  return z.coerce.number().int().min(1).max(pageSize).default(pageSize);
}

// What a list and a table share: the fields `q`, the filters and `sort`, for the API and for the URL. A filter named
// like a fixed field throws when the contract loads.
export function searchShapes(
  caller: string,
  { sorts, filters }: Pick<ListSearchConfig, 'sorts' | 'filters'>,
  reservedKeys: readonly string[],
) {
  const filterEntries = Object.entries(filters);
  const reserved = filterEntries.find(([key]) => reservedKeys.includes(key));
  if (reserved) throw new Error(`${caller}: filter '${reserved[0]}' clashes with a fixed field`);
  return {
    api: {
      q: query.optional(),
      ...Object.fromEntries(filterEntries.map(([key, values]) => [key, z.enum(values).optional()])),
      sort: z.enum(sorts).default(sorts[0]),
    },
    web: {
      q: webQuery.optional().catch(undefined),
      ...Object.fromEntries(
        filterEntries.map(([key, values]) => [key, z.preprocess(webValue, z.enum(values)).optional().catch(undefined)]),
      ),
      sort: z.preprocess(webValue, z.enum(sorts)).catch(sorts[0]),
    },
  };
}

export function defineListSearch<const Config extends ListSearchConfig>(
  config: CheckedConfig<Config>,
): ListSearch<Config> {
  const defaultSort = config.sorts[0];
  const shapes = searchShapes('defineListSearch', config, RESERVED_KEYS);
  const keyParts = checkCursorKeys(config.sorts, config.cursorKeys);
  const apiShape = {
    ...shapes.api,
    cursor: z.string().max(MAX_CURSOR_LENGTH).optional(),
    ...(config.pageSize === undefined ? {} : { limit: limitField(config.pageSize, 'defineListSearch') }),
  };
  // `overwrite` keeps it a `ZodObject`; it removes the empty `q` (undefined after the transform) from the output.
  const api = z.object(apiShape).strict().overwrite(withoutUndefined);
  const web = z
    .object(shapes.web)
    .transform((values) =>
      withoutUndefined({ ...values, sort: values.sort === defaultSort ? undefined : values.sort }),
    );
  return {
    api: unsafeCast(api, 'the schema is built from the config; the type describes the same schema'),
    web: unsafeCast(web, 'the schema is built from the config; the types follow that config'),
    defaultSort,
    cursorKeys: config.cursorKeys,
    pageSize: config.pageSize,
    encodeCursor: (sort, parts) => {
      const expected = keyParts.get(sort);
      assert(
        parts.length === expected,
        `cursor for sort order '${sort}' has ${String(parts.length)} key parts, cursorKeys gives ${String(expected)}`,
      );
      return encodeCursor([sort, ...parts]);
    },
  };
}
