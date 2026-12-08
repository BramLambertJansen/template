import { env } from '../env.ts';
import { createPing, createPool } from './pool.ts';
import { createJobsCheck, createWithJob } from './with-job.ts';
export { purgeAppTables } from './purge-app.ts';
import { createWithUser } from './with-user.ts';

const { databaseUrl, jobsDatabaseUrl } = env();
const pool = createPool(databaseUrl);
// Background jobs as app_jobs (ADR 0050 point 2): an own, smaller pool; connects only at the first job or the
// startup check. Two slots: a running batch and the startup check or a second job at the same time.
const JOBS_POOL_SIZE = 2;
const jobsPool = createPool(jobsDatabaseUrl, { applicationName: 'jobs', max: JOBS_POOL_SIZE });
// Connect and query each at most 900 ms: together shorter than the readiness timeout (2 s,
// src/core/api/server/compose.ts), so the ping always ends by itself before the next check.
const PING_TIMEOUT_MS = 900;
const ping = createPing(databaseUrl, PING_TIMEOUT_MS);

// The only entry to the database (framework §1, §6): the rest of the module is internal.
export const withUser = createWithUser(pool);

// One batch of a background job as app_jobs with an advisory lock (ADR 0050 point 1–2); only for the runner, which
// gets it from runServer (src/core/api/server.ts).
export const withJob = createWithJob(jobsPool);

// The startup check before startServer (ADR 0049 point 3): can the server connect as app_jobs? Fails → the server does
// not start.
export const checkJobsDatabase = createJobsCheck(jobsPool);

// Only for readiness (GET /api/ready, ADR 0049): reads nothing, sets no user, own connection.
export const pingDatabase = ping.ping;

// Only when the process stops (startServer, onStopped), after the runner stops: after that every withUser() and every
// withJob() fails.
export async function closeDatabase(): Promise<void> {
  await Promise.all([pool.end(), ping.end(), jobsPool.end()]);
}

// The switch of an integration (spec koppelingsregister); the registry reads it through readSwitch.
export { readIntegrationSwitch } from './integration-switch.ts';

export type { Actor, SessionStrength, Tx, WithUserOptions } from './with-user.ts';
export type { JobRef, JobResult, WithJob, WithJobOptions } from './types.ts';
