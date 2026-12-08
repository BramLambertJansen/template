import type { WithJob } from '../db/types.ts';
import { CORE_JOB_KEYS } from './lock.ts';
import { mailJob, type SendCoreMail } from './mail-job.ts';
import type { JobDefinition } from './runner.ts';

export interface CoreJobDeps {
  // purgeExpired of Better Auth (src/core/api/auth/purge.ts), as auth_service on the pool of Better Auth.
  readonly purgeExpired: (signal?: AbortSignal) => Promise<unknown>;
  // purgeAppTables from src/core/api/db (app.retention_targets and app.purge_expired through the withJob of the job).
  readonly purgeAppTables: (withJob: WithJob, signal?: AbortSignal) => Promise<unknown>;
  // sendCoreMail from src/core/api/auth (core-mail.ts) with the auth of the server (spec mail-outbox, part B).
  readonly sendCoreMail: SendCoreMail;
}

// The jobs of the template (spec achtergrondtaken, part D; spec mail-outbox, part B): purging better_auth and the app
// tables with a retention period, and sending the mail outbox.
export function coreJobs(deps: CoreJobDeps): JobDefinition[] {
  return [
    {
      name: 'core.purge_auth',
      key: CORE_JOB_KEYS.purgeAuth,
      run: async ({ signal }) => {
        await deps.purgeExpired(signal);
      },
    },
    {
      name: 'core.purge',
      key: CORE_JOB_KEYS.purge,
      run: async ({ withJob, signal }) => {
        await deps.purgeAppTables(withJob, signal);
      },
    },
    mailJob(deps.sendCoreMail),
  ];
}
