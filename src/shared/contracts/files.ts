import { z } from 'zod';
import { pageSchema } from '#core/shared/cursor.ts';
import { MAX_FILENAME_LENGTH, MAX_ID_LENGTH, MAX_TIMESTAMP_LENGTH } from '#core/shared/limits.ts';
import { defineListSearch } from '#core/shared/list-search.ts';
import { FILE_LIMITS, MAX_FILE_CONTENT_TYPE_LENGTH, UUID_LENGTH } from '../limits.ts';
import { defineContract } from './kit.ts';

// File storage (spec bestandsopslag, part B): start, complete, list, download and delete own files. The handler checks
// type and size against FILE_LIMITS (FILE_TYPE_NOT_ALLOWED, FILE_TOO_LARGE), not the contract: here only the shape. The
// path id is always a uuid: another id gives VALIDATION before prepare and so before the storage (files/AC-31).

// No control characters (C0, DEL and C1); the same rule is a CHECK on public.files.filename.
function hasControlCharacter(name: string): boolean {
  for (const char of name) {
    const code = char.codePointAt(0) ?? 0;
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) return true;
  }
  return false;
}

export const fileItem = z
  .object({
    id: z.uuid(),
    filename: z.string(),
    contentType: z.string(),
    sizeBytes: z.number().int(),
    // ISO 8601 with time zone; display via format.date.
    createdAt: z.string(),
  })
  .strict();

export const startFileInput = z
  .object({
    filename: z
      .string()
      .min(1)
      .max(MAX_FILENAME_LENGTH)
      .refine((name) => !hasControlCharacter(name)),
    contentType: z.string().min(1).max(MAX_FILE_CONTENT_TYPE_LENGTH),
    // Positive integer without an upper bound in the contract: above FILE_LIMITS.maxBytes is FILE_TOO_LARGE, not
    // VALIDATION.
    sizeBytes: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  })
  .strict();

export const startFileContract = defineContract({
  method: 'POST',
  path: '/files',
  input: startFileInput,
  output: z
    .object({
      id: z.uuid(),
      // The browser sends exactly this method and these headers to the signed URL (uploadFile in the API client).
      upload: z
        .object({ url: z.string(), method: z.literal('PUT'), headers: z.record(z.string(), z.string()) })
        .strict(),
      expiresAt: z.string(),
    })
    .strict(),
  permission: 'files:write',
});

const fileIdInput = z.object({ id: z.uuid() }).strict();

export const completeFileContract = defineContract({
  method: 'POST',
  path: '/files/:id/complete',
  input: fileIdInput,
  output: fileItem,
  permission: 'files:write',
});

// Only ready files; the cursor is [sort, ...key] of the last row: [newest, createdAt, id] or [name-asc, filename,
// createdAt, id] (spec bestandsopslag, part D). Via defineListSearch (rail lijstquery): with it the list also knows q
// (search on file name); limit from 1 to FILE_LIMITS.pageSize. The id is always a uuid, so name-asc budgets UUID_LENGTH
// and the stored (not lower-cased) name, which keeps the cursor within MAX_CURSOR_LENGTH.
export const FILE_SORTS = ['newest', 'name-asc'] as const;
export const filesSearch = defineListSearch({
  sorts: FILE_SORTS,
  filters: {},
  cursorKeys: {
    newest: [MAX_TIMESTAMP_LENGTH, MAX_ID_LENGTH],
    'name-asc': [MAX_FILENAME_LENGTH, MAX_TIMESTAMP_LENGTH, UUID_LENGTH],
  },
  pageSize: FILE_LIMITS.pageSize,
});

export const filesListContract = defineContract({
  method: 'GET',
  path: '/files',
  input: filesSearch.api,
  output: pageSchema(fileItem),
  permission: 'files:read',
});

export const downloadFileContract = defineContract({
  method: 'GET',
  path: '/files/:id/download',
  input: fileIdInput,
  output: z.object({ url: z.string(), expiresAt: z.string() }).strict(),
  permission: 'files:read',
});

export const deleteFileContract = defineContract({
  method: 'DELETE',
  path: '/files/:id',
  input: fileIdInput,
  output: z.null(),
  permission: 'files:write',
});
