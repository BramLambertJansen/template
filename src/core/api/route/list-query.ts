import { z } from 'zod';
import { assert } from '../../shared/assert.ts';
import { decodeCursor } from '../../shared/cursor.ts';
import { MAX_TIMESTAMP_LENGTH } from '../../shared/limits.ts';
import type { ListSearch, ListSearchConfig } from '../../shared/list-search.ts';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import { AppError } from '../errors.ts';

// Shared helpers for list routes (spec lijstpagina, "Lijstquery-helpers", lesson #662): one decoder for the cursor and
// one escape for `ilike`, so a resource does not copy them. Lives in core/api because the decoder throws `AppError`.

// PostgreSQL has no year zero and requires an absolute UTC offset below 16 hours.
export const listCursorTimestamp = z
  .string()
  .max(MAX_TIMESTAMP_LENGTH)
  .pipe(z.iso.datetime({ offset: true }))
  .refine(
    (value) => !value.startsWith('0000') && !/[+-](?:1[6-9]|2\d):\d{2}$/.test(value),
    'Cursor timestamp is out of range',
  );

export type ListCursorParts = readonly [z.ZodType, ...z.ZodType[]];

export type ListCursorKey<Parts extends ListCursorParts> = {
  [K in keyof Parts]: Parts[K] extends z.ZodType ? z.infer<Parts[K]> : never;
};

// `%`, `_` and `\` search literally (`ilike` uses `\` as escape). Total: empty input gives `%%`.
export function containsPattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

// Without a cursor `null`; otherwise the parsed key parts after the sort name. A tampered cursor (ZodError) is input
// from the client and so VALIDATION; every other error (a bug in a key schema) passes on unchanged as INTERNAL_ERROR.
export function decodeListCursor<Config extends ListSearchConfig, Parts extends ListCursorParts>(
  search: ListSearch<Config>,
  input: { readonly sort: Config['sorts'][number]; readonly cursor?: string | undefined },
  parts: Parts,
): ListCursorKey<Parts> | null {
  const { sort, cursor } = input;
  if (cursor === undefined) return null;
  const declared = search.cursorKeys[sort];
  assert(
    declared !== undefined && parts.length === declared.length,
    `decodeListCursor: sort '${sort}' has ${String(parts.length)} key schemas, cursorKeys gives ${String(declared?.length)}`,
  );
  const schema = unsafeCast<z.ZodType<readonly unknown[]>>(
    z.tuple([z.literal(sort), ...parts]),
    'z.tuple with a spread tuple does not yield a fixed tuple; the schema parses an array',
  ).refine(
    (key) => !key.some((part) => typeof part === 'string' && part.includes('\u0000')),
    'Cursor text must not contain NUL',
  );
  try {
    const [, ...key] = decodeCursor(cursor, schema);
    return unsafeCast<ListCursorKey<Parts>>(key, 'the parts after the sort name are parsed by the schemas in parts');
  } catch (error) {
    if (error instanceof z.ZodError) throw new AppError('VALIDATION');
    throw error;
  }
}
