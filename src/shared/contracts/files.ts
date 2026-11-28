import { z } from 'zod';
import { pageSchema } from '#core/shared/cursor.ts';
import { MAX_FILENAME_LENGTH, MAX_ID_LENGTH, MAX_TIMESTAMP_LENGTH } from '#core/shared/limits.ts';
import { defineListSearch } from '#core/shared/list-search.ts';
import { FILE_LIMITS, MAX_FILE_CONTENT_TYPE_LENGTH } from '../limits.ts';
import { defineContract } from './kit.ts';

// Bestandsopslag (spec bestandsopslag, deel B): starten, afronden, lijst, downloaden en verwijderen van eigen bestanden.
// Type en grootte toetst de handler tegen FILE_LIMITS (FILE_TYPE_NOT_ALLOWED, FILE_TOO_LARGE), niet het contract: hier alleen
// de vorm. Het pad-id is altijd een uuid: een ander id geeft VALIDATION vóór prepare en dus vóór de opslag (files/AC-31).

// Geen stuurtekens (C0, DEL en C1); dezelfde regel staat als CHECK op public.files.filename.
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
    // ISO 8601 met tijdzone; tonen via format.date.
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
    // Positief geheel getal zonder bovengrens in het contract: boven FILE_LIMITS.maxBytes is FILE_TOO_LARGE, geen VALIDATION.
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
      // Precies deze methode en headers stuurt de browser naar de signed URL (uploadFile in de API-client).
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

// Alleen ready-bestanden, nieuwste eerst; de cursor is [sort, createdAt, id] van de laatste rij. Via defineListSearch (rail
// lijstquery): daarmee kent de lijst ook q (zoeken op bestandsnaam); limit van 1 t/m FILE_LIMITS.pageSize.
export const FILE_SORTS = ['nieuwste'] as const;
export const filesSearch = defineListSearch({
  sorts: FILE_SORTS,
  filters: {},
  cursorKeys: { nieuwste: [MAX_TIMESTAMP_LENGTH, MAX_ID_LENGTH] },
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
