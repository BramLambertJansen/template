import { and, desc, eq, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { AppError } from '#core/api/errors.ts';
import type { Tx } from '#core/api/db/types.ts';
import type { PrepareContext } from '#core/api/route/kit.ts';
import { containsPattern, decodeListCursor } from '#core/api/route/list-query.ts';
import {
  completeFileContract,
  deleteFileContract,
  downloadFileContract,
  filesListContract,
  filesSearch,
  startFileContract,
  type fileItem,
} from '#shared/contracts/files.ts';
import { FileId } from '#shared/ids.ts';
import { FILE_LIMITS } from '#shared/limits.ts';
import { files } from '../db/schema.ts';
import { defineRoute } from '../kit.ts';
import type { AppServices } from '../services.ts';

// Bestandsopslag (spec bestandsopslag, deel B, "Verloop per route"). Elke handler roept eerst ensureAvailable(): zonder adapter
// STORAGE_UNAVAILABLE (files/AC-21). RLS beperkt alles tot de eigen rijen; een rij van een ander is NOT_FOUND, nooit FORBIDDEN
// (files/AC-13). De opslag zelf zit achter ctx.services.files (createFileService): alleen die maakt STORAGE_UNAVAILABLE.

// Advisory lock per eigenaar bij het starten (twee-sleutelvorm): eigen namespace 'file', verschilt van JOB_LOCK_NAMESPACE
// ('jobs', src/core/api/jobs/lock.ts); test/api/files.int.test.ts bewijst dat.
export const FILE_LOCK_NAMESPACE = 0x66_69_6c_65;

type FileItem = z.input<typeof fileItem>;

const fileRow = z.object({
  id: z.uuid(),
  filename: z.string(),
  contentType: z.string(),
  sizeBytes: z.number().int(),
  status: z.enum(['pending', 'ready']),
  storageKey: z.string(),
  createdAt: z.string(),
});
type FileRow = z.infer<typeof fileRow>;

// ISO 8601 met microseconden: dezelfde waarde gaat ongewijzigd terug in de cursor.
const fileColumns = {
  id: files.id,
  filename: files.filename,
  contentType: files.contentType,
  sizeBytes: files.sizeBytes,
  status: files.status,
  storageKey: files.storageKey,
  createdAt: sql<string>`to_json(${files.createdAt}) #>> '{}'`,
};

function toItem(row: FileRow): FileItem {
  return {
    id: row.id,
    filename: row.filename,
    contentType: row.contentType,
    sizeBytes: row.sizeBytes,
    createdAt: row.createdAt,
  };
}

async function ownFile(tx: Tx, where: SQL | undefined): Promise<FileRow | undefined> {
  const [row] = await tx.select(fileColumns).from(files).where(where).limit(1);
  return row === undefined ? undefined : fileRow.parse(row);
}

const isoInSeconds = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();

// Type en grootte tegen FILE_LIMITS (niet in het contract), dan onder de lock per eigenaar de telling en de insert in één
// statement: van twee gelijktijdige starts bij maxPerUser − 1 slaagt er precies één (files/AC-16).
export const startFileRoute = defineRoute(startFileContract, async ({ input, actor, tx, services }) => {
  services.files.ensureAvailable();
  const allowedTypes: readonly string[] = FILE_LIMITS.allowedTypes;
  if (!allowedTypes.includes(input.contentType)) throw new AppError('FILE_TYPE_NOT_ALLOWED');
  if (input.sizeBytes > FILE_LIMITS.maxBytes) throw new AppError('FILE_TOO_LARGE');

  await tx.execute(sql`select pg_advisory_xact_lock(${FILE_LOCK_NAMESPACE}::int, hashtext(${actor.userId}))`);
  const result = await tx.execute(sql`
    insert into public.files (filename, content_type, size_bytes, upload_expires_at)
    select ${input.filename}, ${input.contentType}, ${input.sizeBytes},
           now() + make_interval(secs => ${FILE_LIMITS.pendingTtlSeconds})
    where (select count(*) from public.files where owner_id = ${actor.userId}) < ${FILE_LIMITS.maxPerUser}
    returning id::text as id`);
  const [inserted] = z.array(z.object({ id: z.uuid() })).parse(result.rows);
  if (inserted === undefined) throw new AppError('FILE_LIMIT_REACHED');

  const expiresAt = isoInSeconds(FILE_LIMITS.uploadUrlTtlSeconds);
  const upload = services.files.createUploadUrl({
    key: `files/${inserted.id}`,
    contentType: input.contentType,
    sizeBytes: input.sizeBytes,
    ttlSeconds: FILE_LIMITS.uploadUrlTtlSeconds,
  });
  return {
    id: inserted.id,
    upload: { url: upload.url, method: upload.method, headers: { ...upload.headers } },
    expiresAt,
  };
});

// Expliciet getypt, zodat defineRoute het resultaat van prepare afleidt vóór de handler: de sleutel volgt uit het gevalideerde uuid.
function statUpload({ input, services }: PrepareContext<{ readonly id: string }, AppServices>) {
  // z.uuid() laat hoofdletters toe; de sleutel is altijd files/<uuid in kleine letters> (zoals storage_key en isFileKey).
  return services.files.stat(`files/${input.id.toLowerCase()}`);
}

// prepare doet stat buiten de transactie; de handler kijkt eerst naar de eigen rij (NOT_FOUND gaat voor een stat-fout) en
// vraagt de uitkomst pas bij een pending-rij op. Een afwijkend of ontbrekend object wijzigt niets (files/AC-10, AC-11).
export const completeFileRoute = defineRoute(
  completeFileContract,
  async ({ input, tx, services, prepared }) => {
    services.files.ensureAvailable();
    const id = FileId.parse(input.id);
    const row = await ownFile(tx, eq(files.id, id));
    if (row === undefined) throw new AppError('NOT_FOUND');
    if (row.status === 'ready') return toItem(row);

    const stored = await prepared();
    if (stored === null || stored.sizeBytes !== row.sizeBytes || stored.contentType !== row.contentType) {
      throw new AppError('FILE_UPLOAD_INCOMPLETE');
    }
    await tx
      .update(files)
      .set({ status: 'ready', uploadExpiresAt: null, completedAt: sql`now()` })
      .where(and(eq(files.id, id), eq(files.status, 'pending')));
    // Raakte de update 0 rijen (een gelijktijdige complete was eerder), dan staat de rij nu ready: opnieuw lezen.
    const done = await ownFile(tx, and(eq(files.id, id), eq(files.status, 'ready')));
    if (done === undefined) throw new AppError('NOT_FOUND');
    return toItem(done);
  },
  { prepare: statUpload },
);

// Alleen ready-bestanden van de eigenaar, nieuwste eerst (files/AC-14); q zoekt in de bestandsnaam (defineListSearch).
export const filesListRoute = defineRoute(filesListContract, async ({ input, actor, tx, services }) => {
  services.files.ensureAvailable();
  const from = decodeListCursor(filesSearch, input, [z.iso.datetime({ offset: true }), z.uuid()]);
  const rows = await tx
    .select(fileColumns)
    .from(files)
    .where(
      and(
        eq(files.ownerId, actor.userId),
        eq(files.status, 'ready'),
        input.q === undefined ? undefined : sql`${files.filename} ilike ${containsPattern(input.q)}`,
        from === null
          ? undefined
          : sql`(${files.createdAt}, ${files.id}) < (${from[0]}::timestamptz, ${from[1]}::uuid)`,
      ),
    )
    .orderBy(desc(files.createdAt), desc(files.id))
    .limit(input.limit + 1);
  const page = rows.slice(0, input.limit).map((row) => fileRow.parse(row));
  const last = page.at(-1);
  return {
    items: page.map(toItem),
    nextCursor:
      rows.length > input.limit && last !== undefined
        ? filesSearch.encodeCursor(input.sort, [last.createdAt, last.id])
        : null,
  };
});

// Alleen een eigen ready-rij; de URL is synchroon ondertekend en verloopt na downloadUrlTtlSeconds (files/AC-15).
export const downloadFileRoute = defineRoute(downloadFileContract, async ({ input, tx, services }) => {
  services.files.ensureAvailable();
  const row = await ownFile(tx, and(eq(files.id, FileId.parse(input.id)), eq(files.status, 'ready')));
  if (row === undefined) throw new AppError('NOT_FOUND');
  const expiresAt = isoInSeconds(FILE_LIMITS.downloadUrlTtlSeconds);
  const { url } = services.files.createDownloadUrl({
    key: row.storageKey,
    filename: row.filename,
    ttlSeconds: FILE_LIMITS.downloadUrlTtlSeconds,
  });
  return { url, expiresAt };
});

// Alleen de database: de trigger files_enqueue_deletion zet de sleutel in app.file_deletions (files/AC-17).
export const deleteFileRoute = defineRoute(deleteFileContract, async ({ input, tx, services }) => {
  services.files.ensureAvailable();
  const deleted = await tx
    .delete(files)
    .where(eq(files.id, FileId.parse(input.id)))
    .returning({ id: files.id });
  if (deleted.length === 0) throw new AppError('NOT_FOUND');
  return null;
});
