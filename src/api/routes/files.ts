import { and, asc, desc, eq, sql, type SQL } from 'drizzle-orm';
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
  startFileInput,
  type fileItem,
} from '#shared/contracts/files.ts';
import { FileId } from '#shared/ids.ts';
import { FILE_LIMITS } from '#shared/limits.ts';
import { files } from '../db/schema.ts';
import { defineRoute } from '../kit.ts';
import type { AppServices } from '../services.ts';

// File storage (spec bestandsopslag, part B, "Verloop per route"). Every handler first calls ensureAvailable(): without
// an adapter STORAGE_UNAVAILABLE (files/AC-21). RLS limits everything to the own rows; a row of someone else is
// NOT_FOUND, never FORBIDDEN (files/AC-13). The storage itself sits behind ctx.services.files (createFileService): only
// that one makes STORAGE_UNAVAILABLE.

// Advisory lock per owner on start (two-key form): own namespace 'file', differs from JOB_LOCK_NAMESPACE
// ('jobs', src/core/api/jobs/lock.ts); test/api/files.int.test.ts proves that.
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

// ISO 8601 with microseconds: the same value goes back unchanged into the cursor.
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

// Type and size against FILE_LIMITS (not in the contract), then under the lock per owner the count and the insert in
// one statement: of two concurrent starts at maxPerUser − 1 exactly one succeeds (files/AC-16).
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

// Typed explicitly, so defineRoute infers the result of prepare before the handler: the key follows from the validated
// uuid.
function statUpload({ input, services }: PrepareContext<{ readonly id: string }, AppServices>) {
  // z.uuid() allows upper case; the key is always files/<uuid in lower case> (like storage_key and isFileKey).
  return services.files.stat(`files/${input.id.toLowerCase()}`);
}

// prepare does stat outside the transaction; the handler first looks at the own row (NOT_FOUND goes before a stat
// error) and asks for the outcome only for a pending row. A deviating or missing object changes nothing (files/AC-10,
// AC-11).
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
    // If the update touched 0 rows (a concurrent complete was earlier), the row is now ready: read again.
    const done = await ownFile(tx, and(eq(files.id, id), eq(files.status, 'ready')));
    if (done === undefined) throw new AppError('NOT_FOUND');
    return toItem(done);
  },
  { prepare: statUpload },
);

const cursorTime = z.iso.datetime({ offset: true });

interface ListInput {
  readonly sort: 'nieuwste' | 'name-asc';
  readonly cursor?: string | undefined;
}

// Per sort order: the rows after the cursor, the order and the key of the last row (files/AC-35).
interface ListOrder {
  readonly after: SQL | undefined;
  readonly orderBy: readonly SQL[];
  readonly key: (last: FileRow) => readonly string[];
}

function newestFirst({ cursor }: ListInput): ListOrder {
  const from = decodeListCursor(filesSearch, { sort: 'nieuwste', cursor }, [cursorTime, z.uuid()]);
  return {
    after:
      from === null ? undefined : sql`(${files.createdAt}, ${files.id}) < (${from[0]}::timestamptz, ${from[1]}::uuid)`,
    orderBy: [desc(files.createdAt), desc(files.id)],
    key: (last) => [last.createdAt, last.id],
  };
}

// The directions differ, so no single row comparison. The cursor holds the name as stored; lower() on both sides. The
// name has the rule of the upload, so a tampered cursor is VALIDATION and not a database error (files/AC-36).
function byName({ cursor }: ListInput): ListOrder {
  const parts = [startFileInput.shape.filename, cursorTime, z.uuid()] as const;
  const from = decodeListCursor(filesSearch, { sort: 'name-asc', cursor }, parts);
  const name = sql`lower(${files.filename})`;
  let after: SQL | undefined;
  if (from !== null) {
    const fromName = sql`lower(${from[0]}::text)`;
    const older = sql`(${files.createdAt}, ${files.id}) < (${from[1]}::timestamptz, ${from[2]}::uuid)`;
    after = sql`(${name} > ${fromName} or (${name} = ${fromName} and ${older}))`;
  }
  return {
    after,
    orderBy: [asc(name), desc(files.createdAt), desc(files.id)],
    key: (last) => [last.filename, last.createdAt, last.id],
  };
}

// Only ready files of the owner (files/AC-14); q searches in the file name (defineListSearch, files/AC-34).
export const filesListRoute = defineRoute(filesListContract, async ({ input, actor, tx, services }) => {
  services.files.ensureAvailable();
  const order = input.sort === 'name-asc' ? byName(input) : newestFirst(input);
  const rows = await tx
    .select(fileColumns)
    .from(files)
    .where(
      and(
        eq(files.ownerId, actor.userId),
        eq(files.status, 'ready'),
        input.q === undefined ? undefined : sql`${files.filename} ilike ${containsPattern(input.q)}`,
        order.after,
      ),
    )
    .orderBy(...order.orderBy)
    .limit(input.limit + 1);
  const page = rows.slice(0, input.limit).map((row) => fileRow.parse(row));
  const last = page.at(-1);
  return {
    items: page.map(toItem),
    nextCursor:
      rows.length > input.limit && last !== undefined ? filesSearch.encodeCursor(input.sort, order.key(last)) : null,
  };
});

// Only an own ready row; the URL is signed synchronously and expires after downloadUrlTtlSeconds (files/AC-15).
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

// Only the database: the trigger files_enqueue_deletion puts the key in app.file_deletions (files/AC-17).
export const deleteFileRoute = defineRoute(deleteFileContract, async ({ input, tx, services }) => {
  services.files.ensureAvailable();
  const deleted = await tx
    .delete(files)
    .where(eq(files.id, FileId.parse(input.id)))
    .returning({ id: files.id });
  if (deleted.length === 0) throw new AppError('NOT_FOUND');
  return null;
});
