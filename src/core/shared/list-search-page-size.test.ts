import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { MAX_PAGE_SIZE } from './limits.ts';
import { defineListSearch } from './list-search.ts';
import { unsafeCast } from './unsafe-cast.ts';

// Spec suite-volgt-contract, section "Ontwerp", item 1 (#656): defineListSearch gets an optional `pageSize`. With
// pageSize the API schema gets the field `limit` (1 to pageSize, default pageSize); without it the schema stays as it was (no `limit`).
const PAGE_SIZE = 10;
const base = {
  sorts: ['newest', 'oldest'],
  filters: {},
  cursorKeys: { newest: [48, 200], oldest: [48, 200] },
} as const;

const withPageSize = defineListSearch({ ...base, pageSize: PAGE_SIZE });
const withoutPageSize = defineListSearch(base);

// `ListSearch.pageSize` does not exist in the type yet: read it via the keys, so this file compiles and fails on an
// assertion.
const pageSizeOf = (search: object): unknown => Object.entries(search).find(([name]) => name === 'pageSize')?.[1];

describe('suitecontract/AC-1: limit in the API schema', () => {
  test.each([
    ['the number 1', 1],
    ['the text "1" from a query string', '1'],
    ['a number in the middle', 5],
    ['the text "5"', '5'],
    ['exactly pageSize', PAGE_SIZE],
    ['pageSize as text', String(PAGE_SIZE)],
  ])('suitecontract/AC-1: limit as %s is accepted and returned as a number', (_, limit) => {
    const result = withPageSize.api.safeParse({ limit });

    expect(result.success).toBe(true);
    expect(result.data).toStrictEqual({ sort: 'newest', limit: Number(limit) });
  });

  test('suitecontract/AC-1: without limit it equals pageSize', () => {
    const result = withPageSize.api.safeParse({});

    expect(result.success).toBe(true);
    expect(result.data).toStrictEqual({ sort: 'newest', limit: PAGE_SIZE });
  });

  test.each([
    ['0', 0],
    ['pageSize + 1', PAGE_SIZE + 1],
    ['pageSize + 1 as text', String(PAGE_SIZE + 1)],
    ['1.5', 1.5],
    ['the text "1.5"', '1.5'],
    ['the text "abc"', 'abc'],
    ['a negative number', -1],
  ])('suitecontract/AC-1: limit %s gives a ZodError', (_, limit) => {
    expect(() => withPageSize.api.parse({ limit })).toThrow(z.ZodError);
  });

  test('suitecontract/AC-1: the API schema has limit as a field and stays strict for other unknown fields', () => {
    expect(Object.hasOwn(withPageSize.api.shape, 'limit')).toBe(true);
    expect(withPageSize.api.safeParse({ limit: 1, onbekend: 'x' }).success).toBe(false);
  });

  test('suitecontract/AC-1: limit works together with q, sort, cursor and filters', () => {
    const withPageSize = defineListSearch({ ...base, filters: { rol: ['user', 'admin'] }, pageSize: PAGE_SIZE });

    expect(
      withPageSize.api.safeParse({ q: ' ada ', rol: 'admin', sort: 'oldest', cursor: 'abc', limit: '3' }).data,
    ).toStrictEqual({
      q: 'ada',
      rol: 'admin',
      sort: 'oldest',
      cursor: 'abc',
      limit: 3,
    });
  });

  test('suitecontract/AC-1: pageSize is the default value, also when pageSize is 1 (limit can then only be 1)', () => {
    const one = defineListSearch({ ...base, pageSize: 1 });

    expect(one.api.safeParse({}).data).toStrictEqual({ sort: 'newest', limit: 1 });
    expect(one.api.safeParse({ limit: 2 }).success).toBe(false);
  });

  test('suitecontract/AC-1: pageSize may be exactly MAX_PAGE_SIZE', () => {
    const max = defineListSearch({ ...base, pageSize: MAX_PAGE_SIZE });

    expect(max.api.safeParse({ limit: MAX_PAGE_SIZE }).success).toBe(true);
    expect(max.api.safeParse({ limit: MAX_PAGE_SIZE + 1 }).success).toBe(false);
  });
});

describe('suitecontract/AC-1: the web schema and ListSearch.pageSize', () => {
  test('suitecontract/AC-1: the web schema has no limit: the field is dropped, it never gets into the URL', () => {
    const result = withPageSize.web.safeParse({ limit: 5, q: 'ada' });

    expect(result.success).toBe(true);
    expect(result.data).toStrictEqual({ q: 'ada' });
  });

  test('suitecontract/AC-1: the web schema without limit gives the same result as without pageSize', () => {
    expect(withPageSize.web.safeParse({ sort: 'oldest', q: 'ada' }).data).toStrictEqual(
      withoutPageSize.web.safeParse({ sort: 'oldest', q: 'ada' }).data,
    );
    expect(withPageSize.web.safeParse({}).data).toStrictEqual({});
  });

  test('suitecontract/AC-1: ListSearch.pageSize returns the value from the config', () => {
    expect(pageSizeOf(withPageSize)).toBe(PAGE_SIZE);
  });
});

describe('suitecontract/AC-1: without pageSize everything stays as it is now', () => {
  test('suitecontract/AC-1: limit is an unknown field (error)', () => {
    expect(() => withoutPageSize.api.parse({ limit: 1 })).toThrow(z.ZodError);
    expect(withoutPageSize.api.safeParse({ limit: '1' }).success).toBe(false);
  });

  test('suitecontract/AC-1: the API schema has no limit and no default value for it', () => {
    expect(Object.hasOwn(withoutPageSize.api.shape, 'limit')).toBe(false);
    expect(withoutPageSize.api.safeParse({}).data).toStrictEqual({ sort: 'newest' });
  });

  test('suitecontract/AC-1: ListSearch.pageSize is undefined', () => {
    expect(pageSizeOf(withoutPageSize)).toBeUndefined();
  });
});

describe('suitecontract/AC-2: invalid pageSize or a filter with the name limit', () => {
  test.each([
    ['0', 0],
    ['a negative number', -1],
    ['a decimal number', 1.5],
    ['MAX_PAGE_SIZE + 1', MAX_PAGE_SIZE + 1],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
  ])('suitecontract/AC-2: pageSize %s throws on load with a message that names pageSize', (_, pageSize) => {
    expect(() => defineListSearch({ ...base, pageSize })).toThrow(/defineListSearch: .*pageSize/);
  });

  test('suitecontract/AC-2: a pageSize that is not a number (text) throws with a message that names pageSize', () => {
    const text = unsafeCast<number>('25', 'proves that a text is no valid pageSize');

    expect(() => defineListSearch({ ...base, pageSize: text })).toThrow(/defineListSearch: .*pageSize/);
  });

  test('suitecontract/AC-2: the message for a pageSize that is too large names the limit MAX_PAGE_SIZE', () => {
    expect(() => defineListSearch({ ...base, pageSize: MAX_PAGE_SIZE + 1 })).toThrow(/MAX_PAGE_SIZE/);
  });

  test('suitecontract/AC-2: a filter with the name limit throws, with pageSize', () => {
    expect(() => defineListSearch({ ...base, filters: { limit: ['a', 'b'] }, pageSize: PAGE_SIZE })).toThrow(
      /defineListSearch: .*limit/,
    );
  });

  test('suitecontract/AC-2: a filter with the name limit also throws without pageSize (reserved name)', () => {
    expect(() => defineListSearch({ ...base, filters: { limit: ['a', 'b'] } })).toThrow(/defineListSearch: .*limit/);
  });

  test.each(['q', 'sort', 'cursor'])('suitecontract/AC-2: the existing reserved name %s keeps throwing', (name) => {
    expect(() => defineListSearch({ ...base, filters: { [name]: ['a', 'b'] } })).toThrow(/defineListSearch/);
  });

  test('suitecontract/AC-2: valid edges (1 and MAX_PAGE_SIZE) do not throw', () => {
    expect(() => defineListSearch({ ...base, pageSize: 1 })).not.toThrow();
    expect(() => defineListSearch({ ...base, pageSize: MAX_PAGE_SIZE })).not.toThrow();
  });
});
