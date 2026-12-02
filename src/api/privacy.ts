import { asc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { defineExporter, type PrivacyConfig } from '#core/api/privacy/index.ts';
import { UserId } from '#core/shared/ids.ts';
import { files } from './db/schema.ts';

// Spec privacy, deel B: wat de template in GET /api/me/export zet naast app.export_me(). Een exporter filtert expliciet op
// userId, niet alleen via RLS (ADR 0051 punt 10). Alleen metadata, niet de inhoud (OV-2).
const bestand = z
  .object({
    naam: z.string(),
    type: z.string(),
    grootte: z.number().int(),
    status: z.string(),
    aangemaakt: z.string(),
  })
  .strict();

export const filesExporter = defineExporter({
  name: 'bestanden',
  output: z.array(bestand),
  run: (tx, userId) =>
    tx
      .select({
        naam: files.filename,
        type: files.contentType,
        grootte: files.sizeBytes,
        status: files.status,
        aangemaakt: sql<string>`to_json(${files.createdAt}) #>> '{}'`,
      })
      .from(files)
      .where(eq(files.ownerId, UserId.parse(userId)))
      .orderBy(asc(files.createdAt), asc(files.id)),
});

// Geen verwijderaar: elke template-tabel heeft een foreign key met cascade naar better_auth."user".
export const privacy: PrivacyConfig = { exporters: [filesExporter], erasers: [] };
