import type { JobDefinition } from '#core/api/jobs/index.ts';
import type { FileService } from '#core/api/storage/index.ts';
import { FILE_DELETION_MARGIN_SECONDS, FILE_LIMITS } from '#shared/limits.ts';
import { deletionMinAgeSeconds, filesDeleteBlobsJob } from './files.ts';

export interface AppJobDeps {
  // The FileService of composeFiles; missing for an app without files in the ServerConfig.
  readonly files: FileService | undefined;
}

// The background jobs of the app (spec achtergrondtaken, ADR 0050; numbers from 100). src/api/server.ts passes them as
// a function to runServer. files.delete-blobs only with an adapter (spec bestandsopslag, files/AC-29): without an
// adapter it can delete nothing and the rows stay in the queue until there is one. appJobs always computes the waiting
// time, also without an adapter: a sum that is too large is then a startup error and not only an error in the first
// round (files/AC-32).
export function appJobs(deps: AppJobDeps): readonly JobDefinition[] {
  const minAgeSeconds = deletionMinAgeSeconds(FILE_LIMITS.uploadUrlTtlSeconds, FILE_DELETION_MARGIN_SECONDS);
  return deps.files?.available === true ? [filesDeleteBlobsJob(deps.files, minAgeSeconds)] : [];
}
