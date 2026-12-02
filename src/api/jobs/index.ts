import type { JobDefinition } from '#core/api/jobs/index.ts';
import type { FileService } from '#core/api/storage/index.ts';
import { filesDeleteBlobsJob } from './files.ts';

export interface AppJobDeps {
  // De FileService van composeFiles; ontbreekt bij een app zonder files in de ServerConfig.
  readonly files: FileService | undefined;
}

// De achtergrondtaken van de app (spec achtergrondtaken, ADR 0050; nummers vanaf 100). src/api/server.ts geeft ze als functie
// aan runServer. files.delete-blobs alleen met een adapter (spec bestandsopslag, files/AC-29): zonder adapter kan hij niets
// verwijderen en blijven de rijen in de wachtrij tot er wel een is.
export function appJobs(deps: AppJobDeps): readonly JobDefinition[] {
  return deps.files?.available === true ? [filesDeleteBlobsJob(deps.files)] : [];
}
