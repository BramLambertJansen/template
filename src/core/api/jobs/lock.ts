// The advisory lock of a background job (ADR 0050 point 1): two-key form (namespace, job number). That lock space does
// not collide with the one-key form of hashtext(…) locks (such as the last-admin lock). Read by withJob
// (src/core/api/db/with-job.ts) and purgeExpired (src/core/api/auth/purge.ts); no import of pg.

// A fixed int4 ('jobs' as ASCII: 0x6a6f6273). Changing it lets an old and a new version run the same job side by side
// during a rollout: only with an ADR.
export const JOB_LOCK_NAMESPACE = 0x6a_6f_62_73;

// Job numbers: 1–99 for core, from 100 for the app (spec achtergrondtaken, OV-C2).
export const CORE_JOB_KEYS = { purgeAuth: 1, purge: 2, mail: 3 } as const;
export const MAX_CORE_JOB_KEY = 99;
export const MIN_APP_JOB_KEY = 100;
// The second key of pg_try_advisory_xact_lock(int4, int4).
export const MAX_JOB_KEY = 2_147_483_647;
