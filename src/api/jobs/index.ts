import type { JobDefinition } from '#core/api/jobs/index.ts';
import type { FileService } from '#core/api/storage/index.ts';
import { FILE_DELETION_MARGIN_SECONDS, FILE_LIMITS } from '#shared/limits.ts';
import { deletionMinAgeSeconds, filesDeleteBlobsJob } from './files.ts';

export interface AppJobDeps {
  // De FileService van composeFiles; ontbreekt bij een app zonder files in de ServerConfig.
  readonly files: FileService | undefined;
}

// De achtergrondtaken van de app (spec achtergrondtaken, ADR 0050; nummers vanaf 100). src/api/server.ts geeft ze als functie
// aan runServer. files.delete-blobs alleen met een adapter (spec bestandsopslag, files/AC-29): zonder adapter kan hij niets
// verwijderen en blijven de rijen in de wachtrij tot er wel een is. De wachttijd rekent appJobs altijd uit, ook zonder adapter:
// een te grote som is dan een opstartfout en niet pas een fout in de eerste ronde (files/AC-32).
export function appJobs(deps: AppJobDeps): readonly JobDefinition[] {
  const minAgeSeconds = deletionMinAgeSeconds(FILE_LIMITS.uploadUrlTtlSeconds, FILE_DELETION_MARGIN_SECONDS);
  return deps.files?.available === true ? [filesDeleteBlobsJob(deps.files, minAgeSeconds)] : [];
}
