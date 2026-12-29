import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { createContracts } from './contract.ts';
import { definePermissions } from './can.ts';
import { baseRoles } from './roles.ts';
import { MAX_SEARCH_LENGTH } from './limits.ts';
import { defineListSearch } from './list-search.ts';

// Spec lijstpagina: one schema, strict for the API (VALIDATION), `.catch()` per field for the URL.
const search = defineListSearch({
  sorts: ['newest', 'oldest', 'name-asc'],
  filters: { rol: ['user', 'admin'], status: ['actief', 'uitgenodigd'] },
  cursorKeys: { newest: [48, 200], oldest: [48, 200], 'name-asc': [200, 200] },
});

describe('defineListSearch: limits', () => {
  test('MAX_SEARCH_LENGTH is 100', () => {
    expect(MAX_SEARCH_LENGTH).toBe(100);
  });

  test('defaultSort is the first sort order', () => {
    expect(search.defaultSort).toBe('newest');
  });
});

describe('defineListSearch: api (strict)', () => {
  test('a valid search goes through; q is trimmed', () => {
    const result = search.api.safeParse({ q: '  ada  ', rol: 'admin', status: 'actief', sort: 'name-asc' });

    expect(result.success).toBe(true);
    expect(result.data).toStrictEqual({ q: 'ada', rol: 'admin', status: 'actief', sort: 'name-asc' });
  });

  test('without sort the default sort order applies; without q or filters those are absent', () => {
    const result = search.api.safeParse({});

    expect(result.success).toBe(true);
    expect(result.data).toStrictEqual({ sort: 'newest' });
  });

  test('the cursor from the contract is accepted', () => {
    expect(search.api.safeParse({ cursor: 'abc' }).success).toBe(true);
  });

  test.each([
    ['unknown key', { onbekend: '1' }],
    ['invalid sort', { sort: 'onzin' }],
    ['invalid filter rol', { rol: 'koning' }],
    ['invalid filter status', { status: 'weg' }],
    ['q longer than MAX_SEARCH_LENGTH', { q: 'a'.repeat(MAX_SEARCH_LENGTH + 1) }],
  ])('%s gives a ZodError', (_, input) => {
    expect(() => search.api.parse(input)).toThrow(z.ZodError);
  });

  test('q of exactly MAX_SEARCH_LENGTH is allowed', () => {
    expect(search.api.safeParse({ q: 'a'.repeat(MAX_SEARCH_LENGTH) }).success).toBe(true);
  });

  test.each(['', '   '])('q %j (only spaces) counts as empty: no error, not in the output', (q) => {
    const result = search.api.safeParse({ q });

    expect(result.success).toBe(true);
    expect(result.data).not.toHaveProperty('q');
  });

  test('% _ and \\ stay literal in q (escaping happens in the query)', () => {
    expect(search.api.safeParse({ q: '50%_\\' }).data).toStrictEqual({ q: '50%_\\', sort: 'newest' });
  });
});

describe('defineListSearch: web (.catch per field)', () => {
  test('valid values stay', () => {
    expect(search.web.parse({ q: 'ada', rol: 'admin', sort: 'oldest' })).toStrictEqual({
      q: 'ada',
      rol: 'admin',
      sort: 'oldest',
    });
  });

  test('invalid values fall back and never give an error (AC-6)', () => {
    const result = search.web.safeParse({
      sort: 'onzin',
      rol: 'koning',
      status: 3,
      q: 'a'.repeat(MAX_SEARCH_LENGTH + 1),
    });

    expect(result.success).toBe(true);
    expect(result.data).toStrictEqual({});
  });

  test('unknown keys are ignored', () => {
    expect(search.web.safeParse({ onbekend: 'x', rol: 'user' }).data).toStrictEqual({ rol: 'user' });
  });

  test('default values do not get into the output, so not into the URL', () => {
    expect(search.web.parse({ sort: 'newest' })).toStrictEqual({});
    expect(search.web.parse({})).toStrictEqual({});
  });

  test.each(['', '   '])('q %j is left out', (q) => {
    expect(search.web.parse({ q })).toStrictEqual({});
  });

  test('q is trimmed', () => {
    expect(search.web.parse({ q: '  ada ' })).toStrictEqual({ q: 'ada' });
  });
});

describe('defineListSearch: contract and reserved keys', () => {
  test('api is a strict ZodObject that passes defineContract as input and keeps refusing invalid fields', () => {
    const { defineContract } = createContracts(definePermissions(baseRoles, {}));

    const contract = defineContract({
      method: 'GET',
      path: '/lijst',
      input: search.api,
      output: z.object({}),
      permission: 'app.use',
    });

    expect(contract.input.safeParse({ onbekend: 'x' }).success).toBe(false);
    expect(contract.input.safeParse({ q: 'ada' }).success).toBe(true);
  });

  test.each(['q', 'sort', 'cursor'])('a filter with the key %s makes defineListSearch throw', (key) => {
    expect(() => defineListSearch({ sorts: ['a'], filters: { [key]: ['x'] }, cursorKeys: { a: [1] } })).toThrow(key);
  });

  test('web: a number as q (TanStack parses ?q=2026) becomes the string "2026"', () => {
    expect(search.web.parse({ q: 2026 })).toStrictEqual({ q: '2026' });
  });
});

test('a NUL in q is refused by the API and dropped by the web (lijstpagina/AC-25)', () => {
  const input = { q: 'a\u0000da', rol: 'admin' };

  expect.soft(() => search.api.parse(input)).toThrow(z.ZodError);
  expect(search.web.parse(input)).toStrictEqual({ rol: 'admin' });
});
