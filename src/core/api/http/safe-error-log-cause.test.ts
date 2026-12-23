import { describe, expect, test, vi } from 'vitest';
import { AppError } from '../errors.ts';
import { runJobsOnce } from '../jobs/runner.ts';
import { logUnexpectedError } from './safe-error-log.ts';

// The SQLSTATE of a wrapped error (spec veilige-runtime-logging, "The SQLSTATE of a wrapped error").
const SECRET = 'alice@example.com';

class DrizzleQueryError extends Error {}

const withCode = (code: string) => Object.assign(new Error('driver error'), { code });

// The error `depth` causes deep under wrappers; only the outermost one is a DrizzleQueryError.
function wrapped(inner: Error, depth: number): Error {
  let error = inner;
  for (let level = 1; level < depth; level += 1) error = new Error('wrapper', { cause: error });
  return depth === 0 ? error : new DrizzleQueryError('query failed', { cause: error });
}

function entryFor(error: unknown): unknown {
  const write = vi.fn();
  logUnexpectedError({ requestId: 'r' }, error, write);
  expect(write).toHaveBeenCalledOnce();
  return write.mock.calls[0]?.[1];
}

describe('logUnexpectedError with a cause chain', () => {
  test.each([1, 2, 3])(
    'veilige-runtime-logging/AC-5: a SQLSTATE %i causes deep is logged with the class of the outermost error',
    (depth) => {
      expect(entryFor(wrapped(withCode('42883'), depth))).toStrictEqual({
        requestId: 'r',
        errorClass: 'DrizzleQueryError',
        code: '42883',
      });
    },
  );

  test('veilige-runtime-logging/AC-5: four causes deep and a cause that refers to itself give no code', () => {
    const circular = new DrizzleQueryError('loop');
    circular.cause = circular;
    const expected = { requestId: 'r', errorClass: 'DrizzleQueryError' };

    expect(entryFor(wrapped(withCode('42883'), 4))).toStrictEqual(expected);
    expect(entryFor(circular)).toStrictEqual(expected);
  });

  test.each(['EPIPE', 'ECONNRESET'])(
    'veilige-runtime-logging/AC-5: %s is no SQLSTATE, on the error itself and on a cause',
    (code) => {
      expect([entryFor(withCode(code)), entryFor(wrapped(withCode(code), 1))]).toStrictEqual([
        { requestId: 'r', errorClass: 'Error' },
        { requestId: 'r', errorClass: 'DrizzleQueryError' },
      ]);
    },
  );

  test('veilige-runtime-logging/AC-5: an AppError keeps its own code with a SQLSTATE in its cause', () => {
    expect(entryFor(new AppError('LAST_ADMIN', { cause: withCode('P0001') }))).toStrictEqual({
      requestId: 'r',
      errorClass: 'AppError',
      code: 'LAST_ADMIN',
    });
  });

  test('veilige-runtime-logging/AC-5: of the chain only the SQLSTATE reaches the line, no message, query or detail', () => {
    const inner = Object.assign(new Error(`message ${SECRET}`), {
      code: '42883',
      detail: `detail ${SECRET}`,
      query: `select '${SECRET}'`,
      parameters: [SECRET],
    });
    const outer = Object.assign(new DrizzleQueryError(`Failed query ${SECRET}`, { cause: inner }), {
      query: `select '${SECRET}'`,
      params: [SECRET],
    });

    expect(entryFor(outer)).toStrictEqual({ requestId: 'r', errorClass: 'DrizzleQueryError', code: '42883' });
  });

  test('veilige-runtime-logging/AC-5: a getter that throws in the chain does not make the function throw', () => {
    const broken = new Error('broken');
    for (const property of ['code', 'cause']) {
      Object.defineProperty(broken, property, {
        get: () => {
          throw new Error(SECRET);
        },
      });
    }

    expect(entryFor(new DrizzleQueryError('query failed', { cause: broken }))).toStrictEqual({
      requestId: 'r',
      errorClass: 'DrizzleQueryError',
    });
  });

  test('veilige-runtime-logging/AC-5: a job with the EPIPE error logs only the class', async () => {
    const lines: Readonly<Record<string, unknown>>[] = [];
    await runJobsOnce({
      core: [],
      app: [{ name: 'app.fixture', key: 100, run: () => Promise.reject(withCode('EPIPE')) }],
      withJob: () => Promise.resolve({ ran: false }),
      log: (line) => {
        lines.push(line);
      },
    });

    expect(lines.map((line) => line['errorClass'])).toStrictEqual(['Error']);
  });
});
