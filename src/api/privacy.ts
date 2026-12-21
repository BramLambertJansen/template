import { asc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { defineExporter, type PrivacyConfig } from '#core/api/privacy/index.ts';
import { UserId } from '#core/shared/ids.ts';
import { files } from './db/schema.ts';

// Spec privacy, part B: what the template puts in GET /api/me/export next to app.export_me(). An exporter filters
// explicitly on userId, not only via RLS (ADR 0051 point 10). Only metadata, not the content (OV-2).
const bestand = z
  .object({
    naam: z.string(),
    type: z.string(),
    grootte: z.number().int(),
    status: z.string(),
    aangemaakt: z.string(),
  })
  .strict();

// Customers (spec customers, OV-7): own rows, oldest first. Raw SQL because src/api/db/schema.ts is generated and does
// not know public.customers yet; filters explicitly on owner_id (ADR 0051 point 10).
const klant = z
  .object({ naam: z.string(), email: z.string().nullable(), notitie: z.string().nullable(), aangemaakt: z.string() })
  .strict();

export const customersExporter = defineExporter({
  name: 'klanten',
  output: z.array(klant),
  run: async (tx, userId) => {
    const result = await tx.execute(sql`
      select name, email, note, to_json(created_at) #>> '{}' as "createdAt"
      from public.customers
      where owner_id = ${UserId.parse(userId)}
      order by created_at asc, id asc`);
    const rows = z
      .array(
        z.object({
          name: z.string(),
          email: z.string().nullable(),
          note: z.string().nullable(),
          createdAt: z.string(),
        }),
      )
      .parse(result.rows);
    return rows.map((row) => ({ naam: row.name, email: row.email, notitie: row.note, aangemaakt: row.createdAt }));
  },
});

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

// No eraser: every template table has a foreign key with cascade to better_auth."user".
export const privacy: PrivacyConfig = { exporters: [filesExporter, customersExporter], erasers: [] };
