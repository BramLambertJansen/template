import type { WithJob } from '../db/types.ts';
import { JOBS_INTERVAL_SECONDS } from '../../shared/limits.ts';
import { readErrorClass, writeBestEffort } from '../http/safe-error-log.ts';
import { MAX_CORE_JOB_KEY, MAX_JOB_KEY, MIN_APP_JOB_KEY } from './lock.ts';

export type JobLog = (line: Readonly<Record<string, unknown>>) => void;

// What a job gets per round: withJob for each batch, a signal that stop() aborts and the log of the runner (one line
// per outcome, without data). A job with several batches starts no new batch after the abort (drainBatches already does
// that); the running batch finishes its transaction.
export interface JobDeps {
  readonly withJob: WithJob;
  readonly signal: AbortSignal;
  readonly log: JobLog;
}

export interface JobDefinition {
  // For the log (e.g. 'core.purge' or 'app.reminders'); no data.
  readonly name: string;
  // The job number, the second key of the advisory lock: 1–99 core, from 100 the app.
  readonly key: number;
  // Time between the end of a round and the start of the next; default JOBS_INTERVAL_SECONDS.
  readonly intervalSeconds?: number;
  readonly run: (deps: JobDeps) => Promise<void>;
}

export interface JobsConfig {
  readonly core: readonly JobDefinition[];
  readonly app: readonly JobDefinition[];
  readonly withJob: WithJob;
  readonly log?: JobLog;
}

export interface JobsRunner {
  // No new round or batch any more; resolves when every running round is done.
  readonly stop: () => Promise<void>;
}

// One JSON line on stdout, just like the request log (src/core/api/obs/request-log.ts).
const writeJobLine: JobLog = (line) => {
  writeBestEffort(console.log.bind(console), JSON.stringify(line));
};

function createJobDeps(config: JobsConfig, signal: AbortSignal): JobDeps {
  const write = config.log ?? writeJobLine;
  return {
    withJob: config.withJob,
    signal,
    log: (line) => {
      writeBestEffort(write, line);
    },
  };
}

interface KeyRange {
  readonly min: number;
  readonly max: number;
  readonly zone: 'core' | 'app';
}

function checkKey(job: JobDefinition, { min, max, zone }: KeyRange): void {
  if (!Number.isInteger(job.key) || job.key < min || job.key > max) {
    throw new Error(
      `Achtergrondtaak ${job.name}: nummer ${String(job.key)} ligt niet in ${String(min)}–${String(max)} (${zone})`,
    );
  }
}

// At startup (spec achtergrondtaken, OV-C2): every number unique, core 1–99, app from 100 and within int4.
export function validateJobs(config: Pick<JobsConfig, 'core' | 'app'>): void {
  for (const job of config.core) checkKey(job, { min: 1, max: MAX_CORE_JOB_KEY, zone: 'core' });
  for (const job of config.app) checkKey(job, { min: MIN_APP_JOB_KEY, max: MAX_JOB_KEY, zone: 'app' });
  const seen = new Set<number>();
  for (const job of [...config.core, ...config.app]) {
    if (seen.has(job.key)) throw new Error(`Achtergrondtaak ${job.name}: nummer ${String(job.key)} is al in gebruik`);
    seen.add(job.key);
  }
  for (const job of [...config.core, ...config.app]) {
    const interval = job.intervalSeconds;
    if (interval !== undefined && !(Number.isFinite(interval) && interval > 0)) {
      throw new Error(`Achtergrondtaak ${job.name}: interval moet een positief aantal seconden zijn`);
    }
  }
}

// The error class without a message (R-SEC-02): the name of the class, and for a database error the SQLSTATE. Never
// message, SQL or address. Drizzle wraps the pg error (DrizzleQueryError with the driver error in `cause`), so the
// SQLSTATE is also searched for in a short cause chain; then the class of the error that carries the code applies.
const SQLSTATE = /^[0-9A-Z]{5}$/;
const MAX_CAUSE_DEPTH = 3;

export function errorClass(error: unknown): string {
  try {
    if (!(error instanceof Error)) return typeof error;
    let current: unknown = error;
    for (let depth = 0; depth <= MAX_CAUSE_DEPTH && current instanceof Error; depth += 1) {
      const code: unknown = Reflect.get(current, 'code');
      if (typeof code === 'string' && SQLSTATE.test(code)) return `${readErrorClass(current)}:${code}`;
      current = current.cause;
    }
    return readErrorClass(error);
  } catch {
    return 'Error';
  }
}

// One round of one job; never throws. An error is logged and does not stop the process (spec achtergrondtaken, AC-26).
async function runRound(job: JobDefinition, deps: JobDeps): Promise<void> {
  const started = performance.now();
  try {
    await job.run(deps);
  } catch (error) {
    deps.log({
      time: new Date().toISOString(),
      job: job.name,
      outcome: 'error',
      durationMs: Math.round(performance.now() - started),
      errorClass: errorClass(error),
    });
  }
}

// Waits ms, or shorter if the signal aborts.
function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done, { once: true });
  });
}

// Per job its own loop: first a round right away, then the interval after the end of that round. So a job in this
// process never runs twice at the same time (AC-25); across instances the advisory lock guards that.
async function loop(job: JobDefinition, deps: JobDeps): Promise<void> {
  const intervalMs = (job.intervalSeconds ?? JOBS_INTERVAL_SECONDS) * 1000;
  while (!deps.signal.aborted) {
    await runRound(job, deps);
    await pause(intervalMs, deps.signal);
  }
}

// The runner in the API process (ADR 0050 point 1). Makes no connection itself: withJob comes from runServer.
export function startJobs(config: JobsConfig): JobsRunner {
  validateJobs(config);
  const controller = new AbortController();
  const deps = createJobDeps(config, controller.signal);
  const loops = [...config.core, ...config.app].map((job) => loop(job, deps));
  return {
    stop: async () => {
      controller.abort();
      await Promise.all(loops);
    },
  };
}

// One round of every job, in parallel, and wait until all are done: for an adapter of a host that scales to zero
// (ADR 0050 point 7; the template supplies no adapter).
export async function runJobsOnce(config: JobsConfig): Promise<void> {
  validateJobs(config);
  const deps = createJobDeps(config, new AbortController().signal);
  await Promise.all([...config.core, ...config.app].map((job) => runRound(job, deps)));
}
