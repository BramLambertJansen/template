import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { decodeCursor, encodeCursor, pageQuery, pageSchema } from './cursor.ts';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from './limits.ts';

const key = z.object({ createdAt: z.string(), id: z.string() }).strict();

describe('cursor contract (framework §5)', () => {
  test('a cursor makes the round trip, also with non-ASCII', () => {
    const value = { createdAt: '2026-10-09T12:00:00.000Z', id: 'ü-é-漢' };

    expect(decodeCursor(encodeCursor(value), key)).toStrictEqual(value);
    expect(encodeCursor(value)).toMatch(/^[\w-]+$/);
  });

  test.each(['not-base64!', encodeCursor({ id: 1 }), encodeCursor('text')])(
    'a tampered cursor gives a ZodError: %s',
    (cursor) => {
      expect(() => decodeCursor(cursor, key)).toThrow(z.ZodError);
    },
  );

  test('limit: default and hard limit', () => {
    expect(pageQuery.parse({}).limit).toBe(DEFAULT_PAGE_SIZE);
    expect(() => pageQuery.parse({ limit: MAX_PAGE_SIZE + 1 })).toThrow(z.ZodError);
    expect(() => pageQuery.parse({ onbekend: 1 })).toThrow(z.ZodError);
  });

  test('a page has exactly items and nextCursor', () => {
    const page = pageSchema(z.string());

    expect(page.parse({ items: ['a'], nextCursor: null })).toStrictEqual({ items: ['a'], nextCursor: null });
    expect(() => page.parse({ items: [], nextCursor: null, extra: 1 })).toThrow(z.ZodError);
  });
});

// Spec lijstpagina: the cursor is tied to the sort, `encodeCursor([sort, ...sleutel])` with a tuple per sort.
describe('cursor per sort order (spec lijstpagina)', () => {
  const byDate = z.tuple([z.literal('nieuwste'), z.string(), z.string()]);
  const byName = z.tuple([z.literal('naam-az'), z.string(), z.string()]);

  test('a cursor makes the round trip with its own sort order', () => {
    const cursor = encodeCursor(['naam-az', 'ada', 'id-1']);

    expect(decodeCursor(cursor, byName)).toStrictEqual(['naam-az', 'ada', 'id-1']);
  });

  test('a cursor of another sort order gives a ZodError (lijstpagina/AC-7)', () => {
    const cursor = encodeCursor(['nieuwste', '2026-10-09T12:00:00.000Z', 'id-1']);

    expect(() => decodeCursor(cursor, byName)).toThrow(z.ZodError);
    expect(decodeCursor(cursor, byDate)[0]).toBe('nieuwste');
  });

  test('a cursor with a wrong key type gives a ZodError', () => {
    expect(() => decodeCursor(encodeCursor(['naam-az', 42, 'id-1']), byName)).toThrow(z.ZodError);
    expect(() => decodeCursor(encodeCursor(['naam-az', 'ada']), byName)).toThrow(z.ZodError);
    expect(() => decodeCursor(encodeCursor(['naam-az', 'ada', 'id-1', 'extra']), byName)).toThrow(z.ZodError);
  });

  test('a cursor without a sort order (old format) is refused', () => {
    expect(() => decodeCursor(encodeCursor({ createdAt: 'x', id: 'y' }), byName)).toThrow(z.ZodError);
  });
});
