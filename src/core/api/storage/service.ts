import { STORAGE_CALL_TIMEOUT_MS } from '../../shared/limits.ts';
import { AppError } from '../errors.ts';
import {
  isFileKey,
  isFileStorage,
  type DownloadUrlRequest,
  type FileStorage,
  type SignedUpload,
  type StoredFile,
  type UploadUrlRequest,
} from './port.ts';

// createFileService (spec bestandsopslag, "Port"): the only source of STORAGE_UNAVAILABLE. Every error of the adapter,
// a missing adapter and a timeout of stat or delete become `new AppError('STORAGE_UNAVAILABLE')` here, without the original
// message (that does not leak outside). A key that does not match ^files/<uuid>$ is an error in the code: an ordinary
// Error, before the adapter is called (AC-31). Handlers get the service through ctx.services.files (part B).

export interface FileService {
  readonly available: boolean;
  // Without an adapter STORAGE_UNAVAILABLE; every file handler calls this first.
  readonly ensureAvailable: () => void;
  readonly uploadOrigin: string | null;
  readonly createUploadUrl: (request: UploadUrlRequest) => SignedUpload;
  readonly createDownloadUrl: (request: DownloadUrlRequest) => { url: string };
  readonly stat: (key: string) => Promise<StoredFile | null>;
  readonly delete: (key: string) => Promise<void>;
}

export interface FileServiceOptions {
  // Timeout on stat and delete; default STORAGE_CALL_TIMEOUT_MS.
  readonly timeoutMs?: number;
}

function checkKey(key: string): void {
  if (!isFileKey(key)) throw new Error('createFileService: key does not match files/<uuid> (error in the code)');
}

const unavailable = () => new AppError('STORAGE_UNAVAILABLE');

function sync<T>(storage: FileStorage | undefined, key: string, run: (storage: FileStorage) => T): T {
  checkKey(key);
  if (storage === undefined) throw unavailable();
  try {
    return run(storage);
  } catch {
    throw unavailable();
  }
}

async function guarded<T>(
  storage: FileStorage | undefined,
  key: string,
  run: (s: FileStorage) => Promise<T>,
): Promise<T> {
  checkKey(key);
  if (storage === undefined) throw unavailable();
  try {
    return await run(storage);
  } catch {
    throw unavailable();
  }
}

function withTimeout<T>(work: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(unavailable());
    }, timeoutMs);
  });
  return Promise.race([work, timeout]).finally(() => {
    clearTimeout(timer);
  });
}

export function createFileService(storage: FileStorage | undefined, options: FileServiceOptions = {}): FileService {
  if (storage !== undefined && !isFileStorage(storage)) {
    throw new Error('createFileService: only an adapter from defineFileStorage (ADR 0060)');
  }
  const timeoutMs = options.timeoutMs ?? STORAGE_CALL_TIMEOUT_MS;
  return {
    available: storage !== undefined,
    ensureAvailable: () => {
      if (storage === undefined) throw unavailable();
    },
    uploadOrigin: storage?.uploadOrigin ?? null,
    createUploadUrl: (request) => sync(storage, request.key, (s) => s.createUploadUrl(request)),
    createDownloadUrl: (request) => sync(storage, request.key, (s) => s.createDownloadUrl(request)),
    stat: (key) => guarded(storage, key, (s) => withTimeout(s.stat(key), timeoutMs)),
    delete: (key) => guarded(storage, key, (s) => withTimeout(s.delete(key), timeoutMs)),
  };
}
