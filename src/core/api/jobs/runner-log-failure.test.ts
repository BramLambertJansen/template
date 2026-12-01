import { afterEach, expect, test, vi } from 'vitest';
import { expectAbsent } from '../../../../test/support/absence.ts';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import type { WithJob } from '../db/types.ts';
import { runJobsOnce, startJobs, type JobDefinition, type JobLog, type JobsConfig } from './runner.ts';

const withJob: WithJob = () => Promise.resolve({ ran: false });
const jobError = new Error('private job failure: customer@example.test');

function config(run: JobDefinition['run'], log?: JobLog): JobsConfig {
  return {
    core: [],
    app: [{ name: 'app.fixture', key: 100, intervalSeconds: 1, run }],
    withJob,
    ...(log === undefined ? {} : { log }),
  };
}

const throwFromWriter = () => {
  throw new Error('writer unavailable');
};

function malformedJobError(): Error {
  const error = new Error('private job failure');
  Object.defineProperty(error, 'code', {
    get: () => {
      throw new Error('metadata unavailable');
    },
  });
  return error;
}

class WriterPromise extends Promise<undefined> {}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test('veilige-runtime-logging/AC-2: stdout rejections are handled through the default writer', async () => {
  const write = WriterPromise.withResolvers<undefined>();
  const then = vi.spyOn(write.promise, 'then');
  vi.stubGlobal('console', {
    ...console,
    log() {
      expect(this).toBe(console);
      return write.promise;
    },
  });

  try {
    await runJobsOnce(config(() => Promise.reject(jobError)));
    expect(then.mock.calls.some(([, onRejected]) => typeof onRejected === 'function')).toBe(true);
    write.reject(new Error('stdout unavailable'));
  } finally {
    write.resolve(undefined);
    await write.promise.catch(() => undefined);
  }
});

test('veilige-runtime-logging/AC-2: a throwing writer does not reject runJobsOnce', async () => {
  await expect(runJobsOnce(config(() => Promise.reject(jobError), throwFromWriter))).resolves.toBeUndefined();
});

test('veilige-runtime-logging/AC-2: a job continues after its own log call reaches a throwing writer', async () => {
  const writer = vi.fn<JobLog>(throwFromWriter);
  const finishWork = vi.fn(() => Promise.resolve());
  const entry = { job: 'app.fixture', stage: 'started' };
  const run: JobDefinition['run'] = ({ log }) => {
    log(entry);
    return finishWork();
  };

  await expect(runJobsOnce(config(run, writer))).resolves.toBeUndefined();
  expect(writer).toHaveBeenCalledExactlyOnceWith(entry);
  expect(finishWork).toHaveBeenCalledOnce();
});

test.each([
  { failure: 'a throwing writer', error: jobError, log: throwFromWriter },
  { failure: 'throwing error metadata', error: malformedJobError(), log: () => undefined },
])('veilige-runtime-logging/AC-2: the loop runs again and stops after $failure', async ({ error, log }) => {
  vi.useFakeTimers();
  const run = vi.fn<JobDefinition['run']>().mockRejectedValueOnce(error).mockResolvedValue(undefined);
  const jobs = startJobs(config(run, log));

  try {
    await vi.advanceTimersByTimeAsync(1000);
    expect(run).toHaveBeenCalledTimes(2);
  } finally {
    await expect(jobs.stop()).resolves.toBeUndefined();
  }
});

test('veilige-runtime-logging/AC-2: throwing error metadata does not reject runJobsOnce', async () => {
  const log = vi.fn<JobLog>();

  await expect(runJobsOnce(config(() => Promise.reject(malformedJobError()), log))).resolves.toBeUndefined();
  expect(log).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ errorClass: 'Error' }));
});

test('veilige-runtime-logging/AC-2: a writer promise does not hold the loop or runJobsOnce', async () => {
  vi.useFakeTimers();
  const write = WriterPromise.withResolvers<undefined>();
  const then = vi.spyOn(write.promise, 'then');
  const log = unsafeCast<JobLog>(
    () => write.promise,
    'test: a JavaScript logger can return a promise through the void callback type',
  );
  const run = vi.fn<JobDefinition['run']>().mockRejectedValueOnce(jobError).mockResolvedValue(undefined);
  const jobs = startJobs(config(run, log));
  const once = vi.fn();
  const runningOnce = runJobsOnce(config(() => Promise.reject(jobError), log)).then(once);

  try {
    await vi.advanceTimersByTimeAsync(1000);
    expect(run).toHaveBeenCalledTimes(2);
    expect(once).toHaveBeenCalledOnce();
    expect(then.mock.calls.filter(([, onRejected]) => typeof onRejected === 'function')).toHaveLength(2);
    write.reject(new Error('writer unavailable'));
    await expect(jobs.stop()).resolves.toBeUndefined();
  } finally {
    write.resolve(undefined);
    await write.promise.catch(() => undefined);
    await runningOnce;
    await jobs.stop();
  }
});

class DatabaseError extends Error {
  readonly code = '08006';
  readonly detail = 'customer@example.test';
}

test.each([
  new DatabaseError('private query'),
  new Error('private wrapper', { cause: new DatabaseError('private query') }),
])('veilige-runtime-logging/AC-2: the default JSON writer preserves SQLSTATE without the error text', async (error) => {
  const write = vi.spyOn(console, 'log').mockImplementation(() => undefined);

  await runJobsOnce(config(() => Promise.reject(error)));

  expect(write).toHaveBeenCalledOnce();
  const line = String(write.mock.calls[0]?.[0]);
  expect(JSON.parse(line)).toMatchObject({
    job: 'app.fixture',
    outcome: 'error',
    errorClass: 'DatabaseError:08006',
  });
  expectAbsent(line, /private|customer@example\.test/, {
    recognizes: ['private query', 'private wrapper', 'customer@example.test'],
  });
});

test('veilige-runtime-logging/AC-2: a custom class name cannot add free text to a job log', async () => {
  const error = new Error('private job failure');
  Object.defineProperty(error, 'constructor', { value: { name: 'customer@example.test' } });
  const log = vi.fn<JobLog>();

  await runJobsOnce(config(() => Promise.reject(error), log));

  expect(log).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ errorClass: 'Error' }));
});
