import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, open, readFile, rename, rm, stat, writeFile, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { z } from 'zod';
import { MAX_FILE_BYTES, MAX_FILE_URL_TTL_SECONDS } from '../../shared/limits.ts';
import { AppError } from '../errors.ts';
import { defineFileStorage, isFileKey, type FileStorage, type StoredFile } from './port.ts';

// The local adapter (spec bestandsopslag, "Local adapter and dev route", ADR 0060 point 6): only with APP_ENV=local or
// test (composeServer). URLs live on APP_ORIGIN under /api/dev/files/<token>, so uploadOrigin is null and connect-src
// stays 'self'. The token is HMAC-SHA-256 over key, method, expiry time and for PUT size and type, for GET the file
// name; the key is 32 random bytes per createLocalFileStorage (one per process), nowhere on disk or in env (OV-19): a
// restart invalidates outstanding tokens.
// Storage: per object a directory <dir>/files/<uuid> with `data` and `type`. An upload builds that directory under
// <dir>/.tmp and renames it only at the exact size; a rename onto an existing (non-empty) directory fails, so
// write-once is atomic. Errors of the dev route are AppErrors: createApp turns them into `{ code, requestId }`.

const DEV_PATH = '/api/dev/files/';
const DATA = 'data';
const TYPE = 'type';
// The default directory is under os.tmpdir(): files and directories only for the own process (no other users).
const FILE_MODE = 0o600;
const DIR_MODE = 0o700;

const claims = z.discriminatedUnion('m', [
  z.object({ m: z.literal('PUT'), k: z.string(), e: z.number(), s: z.number(), t: z.string() }).strict(),
  z.object({ m: z.literal('GET'), k: z.string(), e: z.number(), f: z.string() }).strict(),
]);
type Claims = z.infer<typeof claims>;
type PutClaims = Extract<Claims, { m: 'PUT' }>;
type GetClaims = Extract<Claims, { m: 'GET' }>;

export interface LocalFileStorageOptions {
  readonly dir: string;
  // Exactly APP_ORIGIN: the URLs are absolute, Vite forwards /api to the API.
  readonly appOrigin: string;
  // The clock in milliseconds; tests move it.
  readonly now?: () => number;
}

export type LocalFileStorage = FileStorage & {
  // The handler for PUT and GET /api/dev/files/:token; createApp mounts it outside CSRF and bodyLimit.
  readonly devRoute: (request: Request) => Promise<Response>;
};

interface Signer {
  readonly sign: (value: Claims) => string;
  readonly verify: (token: string) => Claims | null;
}

function createSigner(): Signer {
  const secret = randomBytes(32);
  const mac = (payload: string) => createHmac('sha256', secret).update(payload).digest('base64url');
  return {
    sign: (value) => {
      const payload = Buffer.from(JSON.stringify(value)).toString('base64url');
      return `${payload}.${mac(payload)}`;
    },
    verify: (token) => {
      const [payload, signature, ...rest] = token.split('.');
      if (payload === undefined || signature === undefined || rest.length > 0) return null;
      const expected = Buffer.from(mac(payload));
      const given = Buffer.from(signature);
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
      try {
        const parsed = claims.safeParse(JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')));
        return parsed.success ? parsed.data : null;
      } catch {
        return null;
      }
    },
  };
}

function checkRequest(key: string, ttlSeconds: number): void {
  if (!isFileKey(key)) throw new Error('local storage: key does not match files/<uuid>');
  if (!Number.isInteger(ttlSeconds) || ttlSeconds < 1 || ttlSeconds > MAX_FILE_URL_TTL_SECONDS) {
    throw new Error('local storage: ttlSeconds outside 1 up to and including MAX_FILE_URL_TTL_SECONDS');
  }
}

// RFC 6266: an ASCII fallback in filename and the real name in filename* (UTF-8, percent-encoded).
export function contentDisposition(filename: string): string {
  const fallback = filename.replace(/[^\x20-\x7e]|["\\%]/g, '_');
  const encoded = encodeURIComponent(filename).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

interface Store {
  readonly dir: string;
  readonly objectDir: (key: string) => string;
  // The clock in milliseconds (LocalFileStorageOptions.now).
  readonly now: () => number;
}

// Only "does not exist" (ENOENT) gives the fallback value; every other error (EACCES, EIO, …) passes through, so that
// createFileService turns it into STORAGE_UNAVAILABLE and the dev route into INTERNAL_ERROR.
async function ifMissing<T, F>(work: Promise<T>, fallback: F): Promise<T | F> {
  try {
    return await work;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return fallback;
    throw error;
  }
}

// Without `type` (an object a test put directly into the directory) the type is application/octet-stream.
async function statObject(store: Store, key: string): Promise<StoredFile | null> {
  const dir = store.objectDir(key);
  const data = await ifMissing(stat(path.join(dir, DATA)), null);
  if (data === null || !data.isFile()) return null;
  const type = await ifMissing(readFile(path.join(dir, TYPE), 'utf8'), 'application/octet-stream');
  return { sizeBytes: data.size, contentType: type };
}

// A write can write fewer bytes than requested: continue until the whole chunk is written.
async function writeAll(handle: FileHandle, chunk: Uint8Array): Promise<void> {
  for (let offset = 0; offset < chunk.byteLength;) {
    const { bytesWritten } = await handle.write(chunk, offset, chunk.byteLength - offset);
    offset += bytesWritten;
  }
}

// Reads the body as a stream into `file` and aborts as soon as it exceeds `limit` bytes; returns the number of bytes.
async function writeBody(body: ReadableStream<Uint8Array> | null, file: string, limit: number): Promise<number> {
  const handle = await open(file, 'wx', FILE_MODE);
  let total = 0;
  try {
    if (body === null) return 0;
    const reader = body.getReader();
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      total += chunk.value.byteLength;
      if (total > limit) {
        await reader.cancel();
        throw new AppError('PAYLOAD_TOO_LARGE');
      }
      await writeAll(handle, chunk.value);
    }
    return total;
  } finally {
    await handle.close();
  }
}

async function put(store: Store, token: PutClaims, request: Request): Promise<Response> {
  if ((request.headers.get('content-type') ?? '').toLowerCase() !== token.t.toLowerCase()) {
    throw new AppError('FORBIDDEN');
  }
  const target = store.objectDir(token.k);
  if ((await ifMissing(stat(target), null)) !== null) throw new AppError('ALREADY_EXISTS');
  const temp = path.resolve(store.dir, '.tmp', randomUUID());
  if (!temp.startsWith(store.dir + path.sep)) throw new Error('local storage: path outside the storage directory');
  await mkdir(temp, { recursive: true, mode: DIR_MODE });
  try {
    const written = await writeBody(request.body, path.join(temp, DATA), token.s);
    // A body shorter than signed does not match the token: store nothing.
    if (written !== token.s) throw new AppError('FORBIDDEN');
    // If the token expired while the body came in, store nothing (files/AC-33): the check sits right before the
    // rename, so that no object appears after the end of the token; the finally cleans up the temporary directory.
    if (store.now() > token.e) throw new AppError('FORBIDDEN');
    await writeFile(path.join(temp, TYPE), token.t, { flag: 'wx', mode: FILE_MODE });
    await commit(temp, target);
    return new Response(null, { status: 201 });
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

const EXISTS: ReadonlySet<unknown> = new Set(['EEXIST', 'ENOTEMPTY']);

// The rename is the write-once boundary: an existing object directory (never empty) makes it fail with EEXIST or
// ENOTEMPTY. Every other error (EACCES, ENOSPC, …) passes through unchanged and becomes INTERNAL_ERROR; put cleans up
// the temporary directory in both cases.
async function commit(temp: string, target: string): Promise<void> {
  await mkdir(path.dirname(target), { recursive: true, mode: DIR_MODE });
  try {
    await rename(temp, target);
  } catch (error) {
    if (error instanceof Error && 'code' in error && EXISTS.has(error.code)) throw new AppError('ALREADY_EXISTS');
    throw error;
  }
}

// Streams the file; the handle closes itself at the end of the stream (or on abort).
async function get(store: Store, token: GetClaims): Promise<Response> {
  const handle = await ifMissing(open(path.join(store.objectDir(token.k), DATA), 'r'), null);
  if (handle === null) throw new AppError('NOT_FOUND');
  let size: number;
  try {
    size = (await handle.stat()).size;
  } catch (error) {
    await handle.close();
    throw error;
  }
  return new Response(Readable.toWeb(handle.createReadStream()), {
    status: 200,
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': contentDisposition(token.f),
      'Content-Length': String(size),
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': 'sandbox',
      'Cache-Control': 'no-store',
    },
  });
}

function devRoute(store: Store, signer: Signer) {
  return async (request: Request): Promise<Response> => {
    const { pathname } = new URL(request.url);
    const token = pathname.startsWith(DEV_PATH) ? signer.verify(pathname.slice(DEV_PATH.length)) : null;
    // Invalid, expired, another method or a key outside files/<uuid>: FORBIDDEN, before any file operation.
    if (token === null || token.m !== request.method || store.now() > token.e || !isFileKey(token.k)) {
      throw new AppError('FORBIDDEN');
    }
    return token.m === 'PUT' ? put(store, token, request) : get(store, token);
  };
}

export function createLocalFileStorage(options: LocalFileStorageOptions): LocalFileStorage {
  const now = options.now ?? Date.now;
  const signer = createSigner();
  // Every way to the disk goes through objectDir: a key outside files/<uuid> never ends up in a path.
  // Then one more path check: the resolved path always lies inside the storage directory.
  const root = path.resolve(options.dir);
  const store: Store = {
    dir: root,
    objectDir: (key) => {
      if (!isFileKey(key)) throw new Error('local storage: key does not match files/<uuid>');
      const full = path.resolve(root, key);
      if (!full.startsWith(root + path.sep)) throw new Error('local storage: path outside the storage directory');
      return full;
    },
    now,
  };
  const url = (claims: Claims) => `${options.appOrigin}${DEV_PATH}${signer.sign(claims)}`;
  return defineFileStorage({
    createUploadUrl: ({ key, contentType, sizeBytes, ttlSeconds }) => {
      checkRequest(key, ttlSeconds);
      if (!Number.isInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > MAX_FILE_BYTES) {
        throw new Error('local storage: sizeBytes outside 1 up to and including MAX_FILE_BYTES');
      }
      const e = now() + ttlSeconds * 1000;
      return {
        url: url({ m: 'PUT', k: key, e, s: sizeBytes, t: contentType }),
        method: 'PUT',
        headers: { 'Content-Type': contentType },
      };
    },
    createDownloadUrl: ({ key, filename, ttlSeconds }) => {
      checkRequest(key, ttlSeconds);
      return { url: url({ m: 'GET', k: key, e: now() + ttlSeconds * 1000, f: filename }) };
    },
    stat: (key) => statObject(store, key),
    delete: async (key) => {
      await rm(store.objectDir(key), { recursive: true, force: true });
    },
    uploadOrigin: null,
    devRoute: devRoute(store, signer),
  });
}
