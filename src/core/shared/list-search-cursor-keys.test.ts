import { describe, expect, test } from 'vitest';
import { AssertionError } from './assert.ts';
import { encodeCursor, maxCursorLength } from './cursor.ts';
import { MAX_CURSOR_LENGTH, MAX_ID_LENGTH, MAX_TIMESTAMP_LENGTH } from './limits.ts';
import { defineListSearch } from './list-search.ts';
import { unsafeCast } from './unsafe-cast.ts';

// Spec lijstpagina, cursor budget per sort order (lesson #444): `cursorKeys` declares per sort order the maximum UTF-16
// length of each key part after the sort name; defineListSearch refuses at definition a key that does not fit in
// MAX_CURSOR_LENGTH.

// Bypassing the type: the runtime check must also hold for config the type does not see (e.g. from JavaScript).
type AnyConfig = Parameters<typeof defineListSearch>[0];

function untyped(config: unknown): AnyConfig {
  return unsafeCast(config, 'runtime test: this config bypasses the type of defineListSearch on purpose');
}

// Largest length L for the second part at which [sorteernaam, L] still falls within MAX_CURSOR_LENGTH.
function largestFitting(sort: string): number {
  let length = 0;
  while (maxCursorLength([sort.length, length + 1]) <= MAX_CURSOR_LENGTH) length += 1;
  return length;
}

describe('MAX_TIMESTAMP_LENGTH (lijstpagina/AC-13)', () => {
  test('is 48', () => {
    expect(MAX_TIMESTAMP_LENGTH).toBe(48);
  });

  test('fits the longest ISO time that Postgres gives for a timestamptz', () => {
    expect('294276-12-31T23:59:59.999999+14:59:59 BC'.length).toBeLessThanOrEqual(MAX_TIMESTAMP_LENGTH);
  });
});

describe('a key that is too long throws at definition (lijstpagina/AC-13)', () => {
  const sort = 'naam-az';
  const fitting = largestFitting(sort);

  test('the largest declaration that fits does not throw', () => {
    expect(maxCursorLength([sort.length, fitting])).toBeLessThanOrEqual(MAX_CURSOR_LENGTH);

    expect(() =>
      defineListSearch({ sorts: ['naam-az'], filters: {}, cursorKeys: { 'naam-az': [fitting] } }),
    ).not.toThrow();
  });

  test('one unit more goes over the limit and throws, with the sort name in the message', () => {
    expect(maxCursorLength([sort.length, fitting + 1])).toBeGreaterThan(MAX_CURSOR_LENGTH);

    expect(() =>
      defineListSearch({ sorts: ['naam-az'], filters: {}, cursorKeys: { 'naam-az': [fitting + 1] } }),
    ).toThrow(/naam-az/);
  });

  test('only the sort order that is too long is named; a short sort order next to it does not throw', () => {
    const define = () =>
      defineListSearch({
        sorts: ['nieuwste', 'naam-az'],
        filters: {},
        cursorKeys: { nieuwste: [MAX_TIMESTAMP_LENGTH, MAX_ID_LENGTH], 'naam-az': [fitting + 1] },
      });

    expect(define).toThrow(Error);
    expect(define).toThrow(/naam-az/);
    expect(define).not.toThrow(/nieuwste/);
  });

  test('the sum of several parts counts, not each part on its own', () => {
    const half = Math.ceil(fitting / 2) + 1;

    expect(maxCursorLength([sort.length, half, half])).toBeGreaterThan(MAX_CURSOR_LENGTH);
    expect(() =>
      defineListSearch({ sorts: ['naam-az'], filters: {}, cursorKeys: { 'naam-az': [half, half] } }),
    ).toThrow(/naam-az/);
  });
});

describe('cursorKeys bypassing the type (lijstpagina/AC-14)', () => {
  test('a missing entry for a sort order throws', () => {
    const config = untyped({ sorts: ['nieuwste', 'oudste'], filters: {}, cursorKeys: { nieuwste: [48] } });

    expect(() => defineListSearch(config)).toThrow(Error);
  });

  test('an extra entry that is not a sort order throws', () => {
    const config = untyped({ sorts: ['nieuwste'], filters: {}, cursorKeys: { nieuwste: [48], onzin: [1] } });

    expect(() => defineListSearch(config)).toThrow(Error);
  });

  test('without cursorKeys it throws', () => {
    const config = untyped({ sorts: ['nieuwste'], filters: {} });

    expect(() => defineListSearch(config)).toThrow(Error);
  });

  test.each([
    ['negative', -1],
    ['not an integer', 1.5],
    ['NaN', Number.NaN],
    ['infinite', Number.POSITIVE_INFINITY],
    ['text', '10'],
  ])('a length that is not an integer >= 0 (%s) throws', (_, length) => {
    const config = untyped({ sorts: ['nieuwste'], filters: {}, cursorKeys: { nieuwste: [MAX_ID_LENGTH, length] } });

    expect(() => defineListSearch(config)).toThrow(Error);
  });

  test('length 0 is allowed', () => {
    expect(() => defineListSearch({ sorts: ['nieuwste'], filters: {}, cursorKeys: { nieuwste: [0] } })).not.toThrow();
  });
});

describe('cursorKeys in the type (lijstpagina/AC-14)', () => {
  test('a missing entry is a type error', () => {
    const define = () =>
      defineListSearch({
        sorts: ['nieuwste', 'oudste'],
        filters: {},
        // @ts-expect-error -- lijstpagina/AC-14: 'oudste' is missing from cursorKeys
        cursorKeys: { nieuwste: [MAX_TIMESTAMP_LENGTH] },
      });

    expect(define).toThrow(Error);
  });

  test('an extra entry is a type error', () => {
    const define = () =>
      defineListSearch({
        sorts: ['nieuwste'],
        filters: {},
        // @ts-expect-error -- lijstpagina/AC-14: 'onzin' is not a sort order
        cursorKeys: { nieuwste: [MAX_TIMESTAMP_LENGTH], onzin: [1] },
      });

    expect(define).toThrow(Error);
  });

  test('an empty tuple is a type error', () => {
    const define = () =>
      defineListSearch({
        sorts: ['nieuwste'],
        filters: {},
        // @ts-expect-error -- lijstpagina/AC-14: every sort order has at least one key part after the sort name
        cursorKeys: { nieuwste: [] },
      });

    expect(typeof define).toBe('function');
  });

  test('leaving out cursorKeys is a type error', () => {
    // @ts-expect-error -- lijstpagina/AC-14: cursorKeys is required
    const define = () => defineListSearch({ sorts: ['nieuwste'], filters: {} });

    expect(define).toThrow(Error);
  });
});

describe('encodeCursor of the list (lijstpagina/AC-15)', () => {
  const search = defineListSearch({
    sorts: ['nieuwste', 'naam-az'],
    filters: {},
    cursorKeys: { nieuwste: [MAX_TIMESTAMP_LENGTH, MAX_ID_LENGTH], 'naam-az': [MAX_ID_LENGTH] },
  });

  test.each([
    ['too few parts', 'nieuwste', ['2026-01-01T00:00:00.000Z']],
    ['too many parts', 'nieuwste', ['2026-01-01T00:00:00.000Z', 'id-1', 'extra']],
    ['no parts', 'naam-az', []],
    ['too many parts with one declared part', 'naam-az', ['ada', 'id-1']],
  ] as const)('%s gives an AssertionError', (_, sort, parts) => {
    expect(() => search.encodeCursor(sort, parts)).toThrow(AssertionError);
  });

  test.each([
    ['nieuwste', ['2026-01-01T00:00:00.000Z', 'id-1']],
    ['naam-az', ['id-1']],
  ] as const)('%s with the right number of parts equals core encodeCursor', (sort, parts) => {
    expect(search.encodeCursor(sort, parts)).toBe(encodeCursor([sort, ...parts]));
  });
});
