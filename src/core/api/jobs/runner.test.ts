import { afterEach, beforeEach, describe, expect, test, vi, type Mock } from 'vitest';
import { JOBS_INTERVAL_SECONDS } from '../../shared/limits.ts';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import type { Tx, WithJob } from '../db/types.ts';
import { CORE_JOB_KEYS, runJobsOnce, startJobs, validateJobs, type JobDefinition, type JobsConfig } from './index.ts';

// Spec achtergrondtaken (namespace jobs), part C: registry and number range (jobs/AC-24), the loop with the first round
// immediately and no overlap (jobs/AC-25), error log without the message and without unhandled rejection (jobs/AC-26)
// and runJobsOnce (jobs/AC-28). Without a database: a simulated withJob and simulated timers (vi.useFakeTimers).

const fakeTx = unsafeCast<Tx>({}, 'test: the simulated withJob does not use the transaction');
const withJob: WithJob = async (_job, work) => ({ ran: true, value: await work(fakeTx) });

interface Deferred {
  readonly promise: Promise<void>;
  readonly resolve: () => void;
  readonly reject: (error: unknown) => void;
}

function deferred(): Deferred {
  let resolve: () => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

type Run = JobDefinition['run'];
// The runner passes { withJob, signal } to every round.
function expectDeps(run: Mock<Run>): void {
  const deps = run.mock.calls[0]?.[0];
  expect(deps?.withJob).toBeTypeOf('function');
  expect(deps?.signal).toBeInstanceOf(AbortSignal);
}
const job = ([name, key]: readonly [string, number], run: Run, intervalSeconds?: number): JobDefinition => ({
  name,
  key,
  run,
  ...(intervalSeconds === undefined ? {} : { intervalSeconds }),
});
const idle: Run = () => Promise.resolve();

type LogLine = Record<string, unknown>;
function config(parts: Partial<JobsConfig> & { log?: (line: LogLine) => void } = {}) {
  return { core: [], app: [], withJob, ...parts } satisfies JobsConfig;
}

// Lets pending microtasks and 0 ms timers run.
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('registry and number range', () => {
  // Changed by spec mail-outbox (part B): mail 3 was added (besides purgeAuth 1 and purge 2).
  test('jobs/AC-24: CORE_JOB_KEYS has purgeAuth 1, purge 2 and mail 3', () => {
    expect(CORE_JOB_KEYS).toStrictEqual({ purgeAuth: 1, purge: 2, mail: 3 });
  });

  test('jobs/AC-24: a valid registry (core 1 up to and including 99, app from 100) does not throw', () => {
    expect(() => {
      validateJobs({
        core: [job(['core.a', 1], idle), job(['core.b', 99], idle)],
        app: [job(['app.a', 100], idle), job(['app.max', 2_147_483_647], idle)],
      });
    }).not.toThrow();
  });

  test.each([
    ['duplicate number within core', [job(['core.a', 5], idle), job(['core.b', 5], idle)], []],
    ['duplicate number within app', [], [job(['app.a', 100], idle), job(['app.b', 100], idle)]],
    ['core job 100 (≥ 100)', [job(['core.a', 100], idle)], []],
    ['core job 0 (< 1)', [job(['core.a', 0], idle)], []],
    ['app job 99 (< 100)', [], [job(['app.a', 99], idle)]],
    ['app job 1 (clashes with the core range)', [], [job(['app.a', 1], idle)]],
    ['app job above int4 (2147483648)', [], [job(['app.a', 2_147_483_648], idle)]],
    ['non-integer number', [], [job(['app.a', 100.5], idle)]],
    ['NaN as number', [], [job(['app.a', Number.NaN], idle)]],
  ])('jobs/AC-24: validateJobs throws on %s', (_label, core, app) => {
    expect(() => {
      validateJobs({ core, app });
    }).toThrow();
  });

  test('jobs/AC-24: startJobs throws at startup on a duplicate number, and no job runs', async () => {
    const run = vi.fn<Run>(idle);

    expect(() =>
      startJobs(config({ core: [job(['core.a', 1], run)], app: [job(['app.a', 100], run), job(['app.b', 100], run)] })),
    ).toThrow();
    await vi.advanceTimersByTimeAsync(JOBS_INTERVAL_SECONDS * 1000);

    expect(run).not.toHaveBeenCalled();
  });

  test('jobs/AC-24: startJobs throws on a core job with number ≥ 100', () => {
    expect(() => startJobs(config({ core: [job(['core.a', 100], idle)] }))).toThrow();
  });

  test('jobs/AC-24: startJobs throws on an app job with number < 100', () => {
    expect(() => startJobs(config({ app: [job(['app.a', 99], idle)] }))).toThrow();
  });
});

describe('startJobs: first round immediately, interval after the end, no overlap', () => {
  test('jobs/AC-25: the first round starts immediately, with the deps of the config', async () => {
    const run = vi.fn<Run>(idle);
    const jobs = startJobs(config({ app: [job(['app.a', 100], run)] }));

    await settle();

    expect(run).toHaveBeenCalledTimes(1);
    expectDeps(run);
    await jobs.stop();
  });

  test('jobs/AC-25: without intervalSeconds JOBS_INTERVAL_SECONDS applies, counted from the end of the previous round', async () => {
    const run = vi.fn<Run>(idle);
    const jobs = startJobs(config({ app: [job(['app.a', 100], run)] }));
    await settle();

    await vi.advanceTimersByTimeAsync(JOBS_INTERVAL_SECONDS * 1000 - 1);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(JOBS_INTERVAL_SECONDS * 1000);
    expect(run).toHaveBeenCalledTimes(3);
    await jobs.stop();
  });

  test('jobs/AC-25: an own intervalSeconds is used', async () => {
    const run = vi.fn<Run>(idle);
    const jobs = startJobs(config({ app: [job(['app.a', 100], run, 5)] }));
    await settle();

    await vi.advanceTimersByTimeAsync(4999);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(2);
    await jobs.stop();
  });

  test('jobs/AC-25: a job that takes longer than the interval does not start again before it is done', async () => {
    const pending = deferred();
    const run = vi.fn<Run>(() => pending.promise);
    const jobs = startJobs(config({ app: [job(['app.a', 100], run, 10)] }));
    await settle();

    await vi.advanceTimersByTimeAsync(35_000);
    expect(run).toHaveBeenCalledTimes(1);

    pending.resolve();
    await settle();
    // The interval counts from the end of the round, not from the start.
    await vi.advanceTimersByTimeAsync(9999);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(2);
    await jobs.stop();
  });

  test('jobs/AC-25: jobs each run in their own loop, even if another job hangs', async () => {
    const stuck = deferred();
    const slow = vi.fn<Run>(() => stuck.promise);
    const fast = vi.fn<Run>(idle);
    const jobs = startJobs(
      config({ core: [job(['core.slow', 1], slow, 10)], app: [job(['app.fast', 100], fast, 10)] }),
    );
    await settle();

    await vi.advanceTimersByTimeAsync(30_000);

    expect(slow).toHaveBeenCalledTimes(1);
    expect(fast).toHaveBeenCalledTimes(4);
    stuck.resolve();
    await jobs.stop();
  });
});

describe('startJobs: error in a job', () => {
  test('jobs/AC-26: a job that throws gives one log line with job name, outcome, duration and class, without a message or address', async () => {
    const log = vi.fn<(line: LogLine) => void>();
    const secretMessage = 'connect ECONNREFUSED postgres://app_jobs:secretword@db.internal.example:5432/app';
    const jobs = startJobs(
      config({
        log,
        app: [
          job(['app.broken', 100], () => {
            vi.advanceTimersByTime(7);
            return Promise.reject(new Error(secretMessage));
          }),
        ],
      }),
    );
    await settle();

    expect(log).toHaveBeenCalledTimes(1);
    const line = log.mock.calls[0]?.[0];
    expect(line).toMatchObject({ job: 'app.broken', outcome: 'error', errorClass: 'Error' });
    expect(typeof line?.['durationMs']).toBe('number');
    const text = JSON.stringify(line);
    for (const forbidden of ['ECONNREFUSED', 'secretword', 'db.internal.example', 'postgres://', 'message']) {
      expect(text).not.toContain(forbidden);
    }
    await jobs.stop();
  });

  test('jobs/AC-26: a pg error with a code becomes DatabaseError:<sqlstate>, never the message', async () => {
    class DatabaseError extends Error {
      readonly code = '57014';
    }
    const log = vi.fn<(line: LogLine) => void>();
    const jobs = startJobs(
      config({
        log,
        app: [job(['app.timeout', 100], () => Promise.reject(new DatabaseError('canceling statement: select secret')))],
      }),
    );
    await settle();

    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({ job: 'app.timeout', outcome: 'error', errorClass: 'DatabaseError:57014' }),
    );
    expect(JSON.stringify(log.mock.calls)).not.toContain('select secret');
    await jobs.stop();
  });

  // Review #1032: Drizzle wraps the pg error in a DrizzleQueryError with the driver error in `cause`; the SQLSTATE must
  // be in the log then too, without the message of either.
  test('jobs/AC-26: a wrapped pg error (cause) logs the class and SQLSTATE of the driver error, never a message', async () => {
    class DatabaseError extends Error {
      readonly code = '42883';
    }
    class DrizzleQueryError extends Error {}
    const wrapped = new DrizzleQueryError('Failed query: select app.purge_expired(secret)', {
      cause: new DatabaseError('function app.purge_expired does not exist'),
    });
    const log = vi.fn<(line: LogLine) => void>();
    const jobs = startJobs(config({ log, app: [job(['app.wrapped', 100], () => Promise.reject(wrapped))] }));
    await settle();

    expect(log).toHaveBeenCalledWith(expect.objectContaining({ errorClass: 'DatabaseError:42883' }));
    expect(JSON.stringify(log.mock.calls)).not.toContain('secret');
    expect(JSON.stringify(log.mock.calls)).not.toContain('does not exist');
    await jobs.stop();
  });

  test('jobs/AC-26: an error without a pg code logs the name of the constructor', async () => {
    class ConnectionFailure extends Error {}
    const log = vi.fn<(line: LogLine) => void>();
    const jobs = startJobs(
      config({ log, app: [job(['app.a', 100], () => Promise.reject(new ConnectionFailure('x')))] }),
    );
    await settle();

    expect(log).toHaveBeenCalledWith(expect.objectContaining({ errorClass: 'ConnectionFailure' }));
    await jobs.stop();
  });

  test('jobs/AC-26: a successful round logs nothing', async () => {
    const log = vi.fn<(line: LogLine) => void>();
    const jobs = startJobs(config({ log, app: [job(['app.a', 100], idle, 1)] }));

    await vi.advanceTimersByTimeAsync(3000);

    expect(log).not.toHaveBeenCalled();
    await jobs.stop();
  });

  test('jobs/AC-26: after an error the next round runs, and a successful round after that logs nothing', async () => {
    const log = vi.fn<(line: LogLine) => void>();
    const run = vi.fn<Run>().mockRejectedValueOnce(new Error('first round fails')).mockResolvedValue(undefined);
    const jobs = startJobs(config({ log, app: [job(['app.a', 100], run, 10)] }));
    await settle();
    expect(log).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(10_000);

    expect(run).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledTimes(1);
    await jobs.stop();
  });

  // Vitest fails the run on an unhandled rejection; this test therefore only needs to run a failing job and stop it.
  test('jobs/AC-26: no unhandled rejection for a failing job (not when stopping either)', async () => {
    const jobs = startJobs(
      config({ log: () => undefined, app: [job(['app.a', 100], () => Promise.reject(new Error('x')), 1)] }),
    );
    await vi.advanceTimersByTimeAsync(3000);
    await expect(jobs.stop()).resolves.toBeUndefined();
    await vi.advanceTimersByTimeAsync(0);
  });

  test('jobs/AC-26: without an own log the default log writes a JSON line without the message', async () => {
    const write = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const jobs = startJobs({
      core: [],
      app: [job(['app.default', 100], () => Promise.reject(new Error('ECONNREFUSED db.internal.example')))],
      withJob,
    });
    await settle();

    expect(write).toHaveBeenCalledTimes(1);
    const text = String(write.mock.calls[0]?.[0]);
    expect(JSON.parse(text)).toMatchObject({ job: 'app.default', outcome: 'error', errorClass: 'Error' });
    expect(text).not.toContain('ECONNREFUSED');
    expect(text).not.toContain('db.internal.example');
    await jobs.stop();
  });
});

describe('startJobs: stopping', () => {
  test('jobs/AC-25: stop() waits for a running round and then starts no new round', async () => {
    const pending = deferred();
    const run = vi.fn<Run>(() => pending.promise);
    const jobs = startJobs(config({ app: [job(['app.a', 100], run, 5)] }));
    await settle();

    let stopped = false;
    const stopping = jobs.stop().then(() => {
      stopped = true;
    });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(stopped).toBe(false);

    pending.resolve();
    await stopping;
    await vi.advanceTimersByTimeAsync(60_000);

    expect(stopped).toBe(true);
    expect(run).toHaveBeenCalledTimes(1);
  });

  test('jobs/AC-27: stop() aborts the signal of a running run and waits until it is done', async () => {
    const pending = deferred();
    let signal: AbortSignal | undefined;
    const run = vi.fn<Run>((jobDeps) => {
      signal = jobDeps.signal;
      return pending.promise;
    });
    const jobs = startJobs(config({ app: [job(['app.a', 100], run, 5)] }));
    await settle();
    expect(signal?.aborted).toBe(false);

    const stopping = jobs.stop();
    await settle();

    expect(signal?.aborted).toBe(true);
    pending.resolve();
    await stopping;
  });

  test('jobs/AC-25: stop() without a running round resolves and after that nothing starts any more', async () => {
    const run = vi.fn<Run>(idle);
    const jobs = startJobs(config({ app: [job(['app.a', 100], run, 5)] }));
    await settle();

    await jobs.stop();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe('runJobsOnce', () => {
  test('jobs/AC-28: runs every job (core and app) exactly one round, with the deps', async () => {
    const core = vi.fn<Run>(idle);
    const app = vi.fn<Run>(idle);

    await runJobsOnce(config({ core: [job(['core.a', 1], core, 5)], app: [job(['app.a', 100], app, 5)] }));
    await vi.advanceTimersByTimeAsync(120_000);

    expect(core).toHaveBeenCalledTimes(1);
    expectDeps(core);
    expect(app).toHaveBeenCalledTimes(1);
    expectDeps(app);
  });

  test('jobs/AC-28: runs the jobs in parallel and waits until all are done', async () => {
    const first = deferred();
    const second = deferred();
    const a = vi.fn<Run>(() => first.promise);
    const b = vi.fn<Run>(() => second.promise);
    let done = false;

    const once = runJobsOnce(config({ core: [job(['core.a', 1], a)], app: [job(['app.b', 100], b)] })).then(() => {
      done = true;
    });
    await settle();
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    expect(done).toBe(false);

    first.resolve();
    await settle();
    expect(done).toBe(false);

    second.resolve();
    await once;
    expect(done).toBe(true);
  });

  test('jobs/AC-28: a failing job is logged as in the loop; the other job runs and runJobsOnce does not throw', async () => {
    const log = vi.fn<(line: LogLine) => void>();
    const other = vi.fn<Run>(idle);

    await runJobsOnce(
      config({
        log,
        core: [job(['core.broken', 1], () => Promise.reject(new Error('secret message')))],
        app: [job(['app.a', 100], other)],
      }),
    );

    expect(other).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({ job: 'core.broken', outcome: 'error', errorClass: 'Error' }),
    );
    expect(JSON.stringify(log.mock.calls)).not.toContain('secret message');
  });
});
