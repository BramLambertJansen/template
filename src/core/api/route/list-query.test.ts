import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { AssertionError } from '../../shared/assert.ts';
import { MAX_ID_LENGTH, MAX_SEARCH_LENGTH, MAX_TIMESTAMP_LENGTH } from '../../shared/limits.ts';
import { defineListSearch } from '../../shared/list-search.ts';
import { AppError } from '../errors.ts';
import { containsPattern, decodeListCursor } from './list-query.ts';

// Spec lijstpagina, "Lijstquery-helpers" (lesson #662): lijstpagina/AC-17 (containsPattern), AC-19 and AC-20
// (decodeListCursor).

describe('containsPattern (lijstpagina/AC-17)', () => {
  test('ordinary text goes between two percent signs', () => {
    expect(containsPattern('abc')).toBe('%abc%');
  });

  test('%, _ and \\ get a \\ in front and so search literally', () => {
    expect(containsPattern('50%_a\\b')).toBe('%50\\%\\_a\\\\b%');
  });

  test('empty input gives %%', () => {
    expect(containsPattern('')).toBe('%%');
  });

  test('MAX_SEARCH_LENGTH times \\ becomes 2 * MAX_SEARCH_LENGTH + 2 characters: % and % around only \\\\ pairs', () => {
    const pattern = containsPattern('\\'.repeat(MAX_SEARCH_LENGTH));

    expect(pattern).toHaveLength(2 * MAX_SEARCH_LENGTH + 2);
    expect(pattern).toBe(`%${'\\\\'.repeat(MAX_SEARCH_LENGTH)}%`);
  });

  test('MAX_SEARCH_LENGTH times a stays unchanged between two percent signs', () => {
    const q = 'a'.repeat(MAX_SEARCH_LENGTH);

    expect(containsPattern(q)).toBe(`%${q}%`);
  });

  test('the length is 2 + q.length + the number of escaped characters', () => {
    const q = '%_\\x_%';

    expect(containsPattern(q)).toHaveLength(2 + q.length + 5);
  });
});

// One sort with two key parts (timestamp, id) and one with two parts for the name.
const search = defineListSearch({
  sorts: ['nieuwste', 'naam-az'],
  filters: {},
  cursorKeys: {
    nieuwste: [MAX_TIMESTAMP_LENGTH, MAX_ID_LENGTH],
    'naam-az': [2 * 100, MAX_ID_LENGTH],
  },
});

const TIME = '2026-01-02T03:04:05.123456+00:00';
const ID = 'id-1';
const parts = [z.iso.datetime({ offset: true }), z.string()] as const;

// The parsed input of the route: `{ sort, cursor }`, as the handler takes it from `input`.
function inputFor(sort: 'nieuwste' | 'naam-az', cursor?: string) {
  return { sort, cursor };
}

function thrownBy(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
}

function expectValidation(error: unknown): void {
  expect(error).toBeInstanceOf(AppError);
  if (!(error instanceof AppError)) return;
  expect(error.code).toBe('VALIDATION');
  expect(error.cause).toBeUndefined();
}

describe('decodeListCursor: valid input (lijstpagina/AC-19)', () => {
  test('without a cursor the outcome is null', () => {
    expect(decodeListCursor(search, inputFor('nieuwste'), parts)).toBeNull();
  });

  test('a cursor from search.encodeCursor gives exactly the key parts, without the sort name', () => {
    const cursor = search.encodeCursor('nieuwste', [TIME, ID]);

    expect(decodeListCursor(search, inputFor('nieuwste', cursor), parts)).toStrictEqual([TIME, ID]);
  });

  test('also works for another sort with its own parts', () => {
    const cursor = search.encodeCursor('naam-az', ['zoë', ID]);

    expect(decodeListCursor(search, inputFor('naam-az', cursor), [z.string(), z.string()])).toStrictEqual(['zoë', ID]);
  });
});

describe('decodeListCursor: invalid cursor is VALIDATION without cause (lijstpagina/AC-19)', () => {
  const invalid: [string, string][] = [
    ['a cursor of another sort', search.encodeCursor('naam-az', ['abc', ID])],
    ['not base64url', '***not base64url***'],
    ['not JSON', Buffer.from('this is not json').toString('base64url')],
    ['a key part of the wrong type', search.encodeCursor('nieuwste', ['not-a-date', ID])],
    ['a key part that is not a string', Buffer.from(JSON.stringify(['nieuwste', TIME, 5])).toString('base64url')],
    ['too few parts', Buffer.from(JSON.stringify(['nieuwste', TIME])).toString('base64url')],
    ['too many parts', Buffer.from(JSON.stringify(['nieuwste', TIME, ID, 'extra'])).toString('base64url')],
    ['a cursor without a sort name', Buffer.from(JSON.stringify([TIME, ID])).toString('base64url')],
  ];

  test.each(invalid)('%s', (_, cursor) => {
    expectValidation(thrownBy(() => decodeListCursor(search, inputFor('nieuwste', cursor), parts)));
  });
});

describe('decodeListCursor: bugs come out visibly (lijstpagina/AC-20)', () => {
  test('parts with a different length than cursorKeys[sort] gives an AssertionError, not an AppError', () => {
    const cursor = search.encodeCursor('nieuwste', [TIME, ID]);
    const error = thrownBy(() => decodeListCursor(search, inputFor('nieuwste', cursor), [z.string()] as const));

    expect(error).toBeInstanceOf(AssertionError);
    expect(error).not.toBeInstanceOf(AppError);
  });

  test('too many parts also gives an AssertionError', () => {
    const cursor = search.encodeCursor('nieuwste', [TIME, ID]);
    const error = thrownBy(() =>
      decodeListCursor(search, inputFor('nieuwste', cursor), [z.string(), z.string(), z.string()] as const),
    );

    expect(error).toBeInstanceOf(AssertionError);
    expect(error).not.toBeInstanceOf(AppError);
  });

  test('the assert comes before decoding: an invalid cursor then also gives an AssertionError', () => {
    const error = thrownBy(() => decodeListCursor(search, inputFor('nieuwste', '***'), [z.string()] as const));

    expect(error).toBeInstanceOf(AssertionError);
    expect(error).not.toBeInstanceOf(AppError);
  });

  test('a key schema that throws an ordinary Error gives that same Error back and not VALIDATION', () => {
    const bug = new Error('bug in the key schema');
    const broken = z.string().transform((): string => {
      throw bug;
    });
    const cursor = search.encodeCursor('nieuwste', [TIME, ID]);
    const error = thrownBy(() => decodeListCursor(search, inputFor('nieuwste', cursor), [broken, z.string()] as const));

    expect(error).toBe(bug);
    expect(error).not.toBeInstanceOf(AppError);
  });
});
