import { describe, expect, test } from 'vitest';
import { MAX_PAGE_SIZE, MAX_SEARCH_LENGTH, MAX_TABLE_ROWS } from './limits.ts';
import { defineTableSearch, tablePageParam, tablePageSchema, tableTotal } from './table-search.ts';
import { unsafeCast } from './unsafe-cast.ts';
import { z } from 'zod';

// Spec table-pages, AC-1 to AC-3: the input of a table (strict for the API, forgiving in the URL) and its answer.
const config = { sorts: ['newest', 'name'], filters: { kind: ['open', 'done'] }, pageSize: 25 } as const;
const search = defineTableSearch(config);
const DEFAULTS = { sort: 'newest', page: 1, limit: 25 };
// Every value of `page` that AC-1 refuses, as a number and as the text of a query string.
const BAD_PAGES: readonly unknown[] = [
  0,
  '0',
  -1,
  '-1',
  1.5,
  '1.5',
  10_001,
  '10001',
  Number.POSITIVE_INFINITY,
  '1e309',
  '',
  'abc',
];

const issuePaths = (input: Record<string, unknown>): unknown => {
  const result = search.api.safeParse(input);
  return result.success ? result.data : result.error.issues.map((issue) => issue.path.join('.'));
};

describe('table-pages/AC-1: the API input of a table', () => {
  test('table-pages/AC-1: without page and limit it is page 1 with pageSize rows', () => {
    expect(search.api.safeParse({}).data).toStrictEqual(DEFAULTS);
  });

  test.each([1, 2, '3', 10_000, '10000'])('table-pages/AC-1: page %j is taken as that number', (page) => {
    expect(search.api.safeParse({ page }).data).toStrictEqual({ ...DEFAULTS, page: Number(page) });
  });

  test('table-pages/AC-1: the highest page is MAX_TABLE_ROWS, which is 10000', () => {
    expect(MAX_TABLE_ROWS).toBe(10_000);
  });

  test.each(BAD_PAGES)('table-pages/AC-1: page %o is refused on the field page', (page) => {
    expect(search.api.safeParse({ page: 2 }).success).toBe(true);
    expect(issuePaths({ page })).toStrictEqual(['page']);
  });

  test.each([1, '7', 25])('table-pages/AC-1: limit %j is taken as that number', (limit) => {
    expect(search.api.safeParse({ limit }).data).toStrictEqual({ ...DEFAULTS, limit: Number(limit) });
  });

  test.each([0, -1, 1.5, 26, '26', '', 'abc'])('table-pages/AC-1: limit %j is refused on the field limit', (limit) => {
    expect(search.api.safeParse({ limit: 25 }).success).toBe(true);
    expect(issuePaths({ limit })).toStrictEqual(['limit']);
  });

  test.each(['cursor', 'offset', 'pageSize'])('table-pages/AC-1: %s is an unknown field', (field) => {
    expect(search.api.safeParse({ page: 2 }).success).toBe(true);
    const result = search.api.safeParse({ page: 2, [field]: '1' });

    expect(result.error?.issues).toMatchObject([{ code: 'unrecognized_keys', keys: [field] }]);
  });

  test('table-pages/AC-1: q, filters and sort are those of a list', () => {
    const q = 'a'.repeat(MAX_SEARCH_LENGTH);

    expect(search.api.safeParse({ q: '  ada ', kind: 'done', sort: 'name' }).data).toStrictEqual({
      ...DEFAULTS,
      q: 'ada',
      kind: 'done',
      sort: 'name',
    });
    expect(search.api.safeParse({ q: '  ' }).data).toStrictEqual(DEFAULTS);
    expect(search.api.safeParse({ q }).success).toBe(true);
    expect(issuePaths({ q: `${q}a` })).toStrictEqual(['q']);
    expect(issuePaths({ q: 'a\u0000' })).toStrictEqual(['q']);
    expect(issuePaths({ kind: 'gone' })).toStrictEqual(['kind']);
    expect(issuePaths({ sort: 'size' })).toStrictEqual(['sort']);
  });

  test('table-pages/AC-1: every table has the one page schema of the kit, by which the suite knows it', () => {
    const other = defineTableSearch({ sorts: ['a'], filters: {}, pageSize: 1 });

    expect(search.api.shape.page).toBe(tablePageParam);
    expect(other.api.shape.page).toBe(tablePageParam);
    expect(search.defaultSort).toBe('newest');
    expect(search.pageSize).toBe(25);
  });
});

const answerSchema = tablePageSchema(z.object({ id: z.string() }).strict());
const answer = { items: [{ id: 'a' }], page: 1, pageSize: 25, total: { count: 1, more: false } };

describe('table-pages: the answer of a table is strict', () => {
  test('table-pages/AC-1: the answer has the one total schema of the kit, and a count of 0 and of 10000 is taken', () => {
    expect(answerSchema.shape.total).toBe(tableTotal);
    expect(answerSchema.safeParse({ ...answer, items: [], total: { count: 0, more: false } }).success).toBe(true);
    expect(answerSchema.safeParse({ ...answer, total: { count: 10_000, more: true } }).success).toBe(true);
  });

  test('table-pages/AC-1: a count above 10000, below 0 or with a fraction, and another field, are refused', () => {
    const rows: Record<string, unknown> = {
      'a count above 10000': { ...answer, total: { count: 10_001, more: true } },
      'a negative count': { ...answer, total: { count: -1, more: false } },
      'a count that is a fraction': { ...answer, total: { count: 1.5, more: false } },
      'another field in the total': { ...answer, total: { count: 1, more: false, all: 4 } },
      'another field in the answer': { ...answer, nextCursor: null },
    };
    const accepted = Object.keys(rows).filter((name) => answerSchema.safeParse(rows[name]).success);

    expect(answerSchema.safeParse(answer).success).toBe(true);
    expect(accepted).toStrictEqual([]);
  });
});

describe('table-pages/AC-2: a wrong config throws when the contract loads', () => {
  test.each<[string, unknown]>([
    ['missing', undefined],
    ['0', 0],
    ['a fraction', 1.5],
    ['a text', '25'],
    ['above MAX_PAGE_SIZE', MAX_PAGE_SIZE + 1],
  ])('table-pages/AC-2: a pageSize that is %s throws with a message that names pageSize', (_name, value) => {
    const pageSize = unsafeCast<number>(value, 'proves that a wrong pageSize is refused at run time');

    expect(() => defineTableSearch({ sorts: ['a'], filters: {}, pageSize })).toThrow(/pageSize/);
  });

  test.each(['q', 'sort', 'cursor', 'limit', 'page'])(
    'table-pages/AC-2: a filter with the name %s throws with a message that names it',
    (name) => {
      const filters = { [name]: ['x'] } as const;

      expect(() => defineTableSearch({ sorts: ['a'], filters, pageSize: 1 })).toThrow(
        new RegExp(`filter\\W+${name}\\b`),
      );
    },
  );

  test('table-pages/AC-2: pageSize 1 and MAX_PAGE_SIZE are taken', () => {
    for (const pageSize of [1, MAX_PAGE_SIZE]) {
      const table = defineTableSearch({ sorts: ['a'], filters: { kind: ['x'] }, pageSize });

      expect(table.api.safeParse({}).data).toStrictEqual({ sort: 'a', page: 1, limit: pageSize });
    }
  });
});

describe('table-pages/AC-3: the web schema of a table', () => {
  test.each([2, '2', 3, '3', 10_000])('table-pages/AC-3: page %j is that page', (page) => {
    expect(search.web.parse({ page })).toStrictEqual({ page: Number(page) });
  });

  test.each([1, '1', ...BAD_PAGES])('table-pages/AC-3: page %o is left out without an error', (page) => {
    expect(search.web.parse({ kind: 'open', page: 2 })).toStrictEqual({ kind: 'open', page: 2 });
    expect(search.web.safeParse({ kind: 'open', page }).data).toStrictEqual({ kind: 'open' });
  });

  test('table-pages/AC-3: q, filters and sort do what they do on a list', () => {
    expect(search.web.parse({ q: ' ada ', kind: 'done', sort: 'name' })).toStrictEqual({
      q: 'ada',
      kind: 'done',
      sort: 'name',
    });
    expect(search.web.parse({ q: 2026 })).toStrictEqual({ q: '2026' });
    expect(search.web.parse({ q: '  ', kind: 'gone', sort: 'newest', other: 'x' })).toStrictEqual({});
    expect(search.web.parse({ q: 'a'.repeat(MAX_SEARCH_LENGTH + 1), sort: 'size' })).toStrictEqual({});
  });

  test('table-pages/AC-3: limit is never in the result', () => {
    expect(search.web.parse({ limit: 5, q: 'ada', page: 2 })).toStrictEqual({ q: 'ada', page: 2 });
  });
});
