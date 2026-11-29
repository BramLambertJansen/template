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

// De lokale bestandsopslag voor integratietests (spec bestandsopslag, deel B): de echte lokale adapter (geen mock) in een eigen
// tijdelijke map, met een verzetbare klok en schakelaars om `stat` of `delete` te laten falen (de route kit wordt zo ook bij een
// onbereikbare provider bewezen, files/AC-18, files/AC-30). `dir` staat voor FILES_LOCAL_DIR: de tests schrijven er direct in
// (files/AC-10). Geen import van test/auth/harness.ts: dat leest env bij het laden.

export interface LocalFilesControl {
  // stat gooit (de provider is onbereikbaar); de service maakt er STORAGE_UNAVAILABLE van.
  failStat: boolean;
  failDelete: boolean;
  // Het aantal aanroepen van stat, om te bewijzen dat een ongeldig id de opslag niet bereikt (files/AC-31).
  statCalls: number;
}

export interface LocalFiles {
  // De opslagmap van de adapter (in productie FILES_LOCAL_DIR).
  readonly dir: string;
  readonly storage: LocalFileStorage;
  // Wat createApp ontvangt: de service uit createFileService, de grenzen van de app en de dev-route.
  readonly config: FilesConfig;
  readonly control: LocalFilesControl;
  // De klok van de adapter (tokens verlopen op deze tijd): schuif hem vooruit om een URL te laten verlopen.
  readonly clock: { offsetMs: number };
  // Zet direct een object in de opslagmap, zoals de lokale adapter het bewaart (map files/<uuid> met `data` en `type`).
  readonly putObject: (id: string, bytes: Uint8Array, contentType: string) => Promise<void>;
  readonly cleanup: () => Promise<void>;
}

export function createLocalFiles(appOrigin: string, limits: FileLimits = FILE_LIMITS): LocalFiles {
  const dir = mkdtempSync(path.join(tmpdir(), 'files-int-'));
  mkdirSync(path.join(dir, 'files'), { recursive: true });
  const clock = { offsetMs: 0 };
  const local = createLocalFileStorage({ dir, appOrigin, now: () => Date.now() + clock.offsetMs });
  const control: LocalFilesControl = { failStat: false, failDelete: false, statCalls: 0 };
  // Een omhulling met schakelaars; de adapter zelf blijft de echte lokale adapter.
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

// Een app zonder adapter (spec bestandsopslag, files/AC-21): alle vijf de routes geven STORAGE_UNAVAILABLE.
export function filesWithoutAdapter(limits: FileLimits = FILE_LIMITS): FilesConfig {
  return { service: createFileService(undefined), limits };
}
