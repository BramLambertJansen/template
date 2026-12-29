import { asc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { defineExporter, type PrivacyConfig } from '#core/api/privacy/index.ts';
import { UserId } from '#core/shared/ids.ts';
import { files } from './db/schema.ts';

// Spec privacy, part B: what the template puts in GET /api/me/export next to app.kit_export_me(). An exporter filters
// explicitly on userId, not only via RLS (ADR 0051 point 10). Only metadata, not the content (OV-2).
const fileItem = z
  .object({
    filename: z.string(),
    contentType: z.string(),
    sizeBytes: z.number().int(),
    status: z.string(),
    createdAt: z.string(),
  })
  .strict();

export const filesExporter = defineExporter({
  name: 'files',
  output: z.array(fileItem),
  run: (tx, userId) =>
    tx
      .select({
        filename: files.filename,
        contentType: files.contentType,
        sizeBytes: files.sizeBytes,
        status: files.status,
        createdAt: sql<string>`to_json(${files.createdAt}) #>> '{}'`,
      })
      .from(files)
      .where(eq(files.ownerId, UserId.parse(userId)))
      .orderBy(asc(files.createdAt), asc(files.id)),
});

// No eraser: every template table has a foreign key with cascade to better_auth."user".
export const privacy: PrivacyConfig = { exporters: [filesExporter], erasers: [] };
