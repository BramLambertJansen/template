// File storage (spec bestandsopslag, ADR 0060). testing.ts (fileStorageContract) is deliberately not here: tests only.
export {
  defineFileStorage,
  isFileKey,
  isFileStorage,
  type DownloadUrlRequest,
  type FileStorage,
  type SignedUpload,
  type StoredFile,
  type UploadUrlRequest,
} from './port.ts';
export { createFileService, type FileService, type FileServiceOptions } from './service.ts';
export { createLocalFileStorage, type LocalFileStorage, type LocalFileStorageOptions } from './local.ts';
