// The port for file storage (spec bestandsopslag, ADR 0060 point 1–2). An adapter is created only through
// defineFileStorage (findable for pnpm check:storage-adapters, which demands that a test file runs fileStorageContract
// on it). Making URLs is synchronous local signing: an adapter that needs a network call for that does not fit the
// port. Handlers never see the adapter directly: createFileService (service.ts) wraps it.

export const FILE_STORAGE: unique symbol = Symbol('defineFileStorage');

// The only shape of a key: `files/<uuid>` (spec bestandsopslag, AC-31); never input, never a file name.
const FILE_KEY = /^files\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function isFileKey(key: string): boolean {
  return FILE_KEY.test(key);
}

export interface SignedUpload {
  readonly url: string;
  readonly method: 'PUT';
  // Exactly these headers the browser sends along (uploadFile in the API client); at least Content-Type.
  readonly headers: Readonly<Record<string, string>>;
}

export interface UploadUrlRequest {
  readonly key: string;
  readonly contentType: string;
  readonly sizeBytes: number;
  readonly ttlSeconds: number;
}

export interface DownloadUrlRequest {
  readonly key: string;
  // Only for Content-Disposition (RFC 6266 filename*); never part of the key.
  readonly filename: string;
  readonly ttlSeconds: number;
}

export interface StoredFile {
  readonly sizeBytes: number;
  readonly contentType: string;
}

export interface FileStorage {
  // The URL writes one object, only if it does not exist yet (write-once; with a provider a conditional write).
  createUploadUrl(request: UploadUrlRequest): SignedUpload;
  // The response has Content-Disposition: attachment, Content-Type: application/octet-stream and, where possible,
  // nosniff.
  createDownloadUrl(request: DownloadUrlRequest): { url: string };
  stat(key: string): Promise<StoredFile | null>;
  // Idempotent: a missing object is not an error.
  delete(key: string): Promise<void>;
  // The origin for connect-src, or null if the URLs live on APP_ORIGIN.
  readonly uploadOrigin: string | null;
}

export type DefinedFileStorage = FileStorage & { readonly [FILE_STORAGE]: true };

export function defineFileStorage<S extends FileStorage>(adapter: S): S & { readonly [FILE_STORAGE]: true } {
  return Object.assign(adapter, { [FILE_STORAGE]: true as const });
}

export function isFileStorage(value: unknown): value is DefinedFileStorage {
  return typeof value === 'object' && value !== null && FILE_STORAGE in value;
}
