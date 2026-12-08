import { mkdirSync, mkdtempSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FilesConfig } from '../../src/core/api/http/create-app.ts';
import {
  createFileService,
  createLocalFileStorage,
  defineFileStorage,
  type LocalFileStorage,
} from '../../src/core/api/storage/index.ts';
import type { FileLimits } from '../../src/core/shared/limits.ts';
import { FILE_LIMITS } from '../../src/shared/limits.ts';

// The local file storage for integration tests (spec bestandsopslag, part B): the real local adapter (no mock) in its own
// temporary directory, with an adjustable clock and switches to make `stat` or `delete` fail (so the route kit is also
// proven with an unreachable provider, files/AC-18, files/AC-30). `dir` stands for FILES_LOCAL_DIR: the tests write into it directly
// (files/AC-10). No import of test/auth/harness.ts: that reads env on load.

export interface LocalFilesControl {
  // stat throws (the provider is unreachable); the service turns it into STORAGE_UNAVAILABLE.
  failStat: boolean;
  failDelete: boolean;
  // The number of calls to stat, to prove that an invalid id does not reach the storage (files/AC-31).
  statCalls: number;
}

export interface LocalFiles {
  // The storage directory of the adapter (in production FILES_LOCAL_DIR).
  readonly dir: string;
  readonly storage: LocalFileStorage;
  // What createApp receives: the service from createFileService, the app's limits and the dev route.
  readonly config: FilesConfig;
  readonly control: LocalFilesControl;
  // The adapter's clock (tokens expire on this time): move it forward to make a URL expire.
  readonly clock: { offsetMs: number };
  // Puts an object directly into the storage directory, as the local adapter stores it (directory files/<uuid> with `data`
  // and `type`).
  readonly putObject: (id: string, bytes: Uint8Array, contentType: string) => Promise<void>;
  readonly cleanup: () => Promise<void>;
}

export function createLocalFiles(appOrigin: string, limits: FileLimits = FILE_LIMITS): LocalFiles {
  const dir = mkdtempSync(path.join(tmpdir(), 'files-int-'));
  mkdirSync(path.join(dir, 'files'), { recursive: true });
  const clock = { offsetMs: 0 };
  const local = createLocalFileStorage({ dir, appOrigin, now: () => Date.now() + clock.offsetMs });
  const control: LocalFilesControl = { failStat: false, failDelete: false, statCalls: 0 };
  // A wrapper with switches; the adapter itself stays the real local adapter.
  const storage = defineFileStorage({
    createUploadUrl: (request) => local.createUploadUrl(request),
    createDownloadUrl: (request) => local.createDownloadUrl(request),
    stat: (key) => {
      control.statCalls += 1;
      return control.failStat ? Promise.reject(new Error('provider onbereikbaar')) : local.stat(key);
    },
    delete: (key) => (control.failDelete ? Promise.reject(new Error('provider onbereikbaar')) : local.delete(key)),
    uploadOrigin: local.uploadOrigin,
  });
  return {
    dir,
    storage: Object.assign(storage, { devRoute: local.devRoute }),
    config: { service: createFileService(storage), limits, devRoute: local.devRoute },
    control,
    clock,
    putObject: async (id, bytes, contentType) => {
      const objectDir = path.join(dir, 'files', id);
      await mkdir(objectDir, { recursive: true });
      await writeFile(path.join(objectDir, 'data'), bytes);
      await writeFile(path.join(objectDir, 'type'), contentType);
    },
    cleanup: () => rm(dir, { recursive: true, force: true }),
  };
}

// An app without an adapter (spec bestandsopslag, files/AC-21): all five routes return STORAGE_UNAVAILABLE.
export function filesWithoutAdapter(limits: FileLimits = FILE_LIMITS): FilesConfig {
  return { service: createFileService(undefined), limits };
}
