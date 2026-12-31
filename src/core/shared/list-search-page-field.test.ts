import { describe, expect, test } from 'vitest';
import { defineListSearch } from './list-search.ts';

// Spec table-pages, AC-4: the table took nothing from a list. `page` is no field of a list, and a filter may have the name.
describe('table-pages/AC-4: page on a list', () => {
  test('table-pages/AC-4: page is still an unknown field for the API of a list', () => {
    const search = defineListSearch({ sorts: ['a'], filters: {}, cursorKeys: { a: [1] }, pageSize: 25 });

    expect(search.api.safeParse({ limit: 2 }).success).toBe(true);
    expect(search.api.safeParse({ page: 2 }).error?.issues).toMatchObject([
      { code: 'unrecognized_keys', keys: ['page'] },
    ]);
  });

  test('table-pages/AC-4: a filter named page still works, for the API and in the URL', () => {
    const search = defineListSearch({ sorts: ['a'], filters: { page: ['front', 'back'] }, cursorKeys: { a: [1] } });

    expect(search.api.safeParse({ page: 'back' }).data).toStrictEqual({ sort: 'a', page: 'back' });
    expect(search.api.safeParse({ page: '2' }).success).toBe(false);
    expect(search.web.parse({ page: 'front' })).toStrictEqual({ page: 'front' });
  });
});
