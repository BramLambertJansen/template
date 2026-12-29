import { z } from 'zod';
import { assert } from './assert.ts';
import { DEFAULT_PAGE_SIZE, MAX_CURSOR_LENGTH, MAX_PAGE_SIZE, MAX_TIMESTAMP_LENGTH } from './limits.ts';

// Cursor contract (framework §5): `{ items, nextCursor }`; the cursor lives only in the TanStack Query query ("Meer laden"),
// not in the URL (spec lijstpagina, OV-1): search, filters and sort order do go there. The cursor is base64url JSON of the sort key;
// the server validates it with the route's schema, so a tampered cursor gives VALIDATION, not SQL.
export function pageSchema<Item extends z.ZodType>(item: Item) {
  return z.object({ items: z.array(item), nextCursor: z.string().nullable() }).strict();
}

export const pageQuery = z
  .object({
    cursor: z.string().max(MAX_CURSOR_LENGTH).optional(),
    limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  })
  .strict();

// Timestamp part of a cursor key. PostgreSQL has no year zero and requires an absolute UTC offset below 16 hours, while
// `z.iso.datetime()` lets both through. The text comes back unchanged, so microseconds stay.
export const listCursorTimestamp = z
  .string()
  .max(MAX_TIMESTAMP_LENGTH)
  .pipe(z.iso.datetime({ offset: true }))
  .refine(
    (value) => !value.startsWith('0000') && !/[+-](?:1[6-9]|2\d):\d{2}$/.test(value),
    'Cursor timestamp is out of range',
  );

// base64url without Buffer: shared code also runs in the browser. The assert (spec lijstpagina, AC-11) stops a cursor the
// input would refuse: better a visible INTERNAL_ERROR than a "Meer laden" that silently gets stuck (lesson #411).
export function encodeCursor(key: unknown): string {
  let binary = '';
  for (const byte of new TextEncoder().encode(JSON.stringify(key))) binary += String.fromCharCode(byte);
  const cursor = btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  assert(
    cursor.length <= MAX_CURSOR_LENGTH,
    `cursor of ${String(cursor.length)} characters is longer than MAX_CURSOR_LENGTH`,
  );
  return cursor;
}

// Longest cursor for a tuple of strings with these maximum UTF-16 lengths (spec lijstpagina, AC-12). JSON turns one unit into
// at most 6 bytes (`\u0001`, a lone surrogate; any other character at most 3 UTF-8 bytes), plus quotes, commas and brackets;
// base64url without padding turns n bytes into ceil(4n/3) characters. A list uses this to test that its key fits in MAX_CURSOR_LENGTH.
export function maxCursorLength(maxLengths: readonly number[]): number {
  const separators = Math.max(maxLengths.length - 1, 0);
  const bytes = 2 + separators + maxLengths.reduce((sum, length) => sum + 2 + 6 * length, 0);
  return Math.ceil((bytes * 4) / 3);
}

function decodeBase64Url(value: string): string {
  const binary = atob(value.replaceAll('-', '+').replaceAll('_', '/'));
  return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
}

export function decodeCursor<Key extends z.ZodType>(cursor: string, key: Key): z.infer<Key> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(decodeBase64Url(cursor));
  } catch {
    throw new z.ZodError([{ code: 'custom', path: ['cursor'], message: 'invalid cursor', input: cursor }]);
  }
  return key.parse(parsed);
}
