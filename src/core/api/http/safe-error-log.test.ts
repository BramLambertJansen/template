import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { AppError } from '../errors.ts';
import { logUnexpectedError } from './safe-error-log.ts';

// Error logging may never contain personal data: only requestId, route, errorClass, code and label.
const EMAIL = 'alice@example.com';

function pgError(): Error {
  return Object.assign(new Error(`duplicate key value (${EMAIL}) SELECT * FROM users WHERE email = $1`), {
    code: '23505',
    detail: `Key (email)=(${EMAIL}) already exists.`,
    query: 'insert into users (email) values ($1)',
    parameters: [EMAIL],
    where: `PL/pgSQL ${EMAIL}`,
    cause: new Error(EMAIL),
  });
}

describe('logUnexpectedError', () => {
  const spy = vi.spyOn(console, 'error');
  beforeEach(() => {
    spy.mockImplementation(() => undefined);
  });
  afterEach(() => {
    spy.mockReset();
  });

  test('logs exactly once, with a string and a plain object with only allowed fields', () => {
    logUnexpectedError({ requestId: 'req-1', route: '/api/notes/:id', label: 'route' }, pgError());

    expect(spy).toHaveBeenCalledOnce();
    const call: readonly unknown[] = spy.mock.calls[0] ?? [];
    const [first, second, ...rest] = call;
    expect(typeof first).toBe('string');
    expect(rest).toEqual([]);
    expect(second).toEqual({
      requestId: 'req-1',
      route: '/api/notes/:id',
      errorClass: 'Error',
      code: '23505',
      label: 'route',
    });
  });

  test('an AppError-like or SQLSTATE code stays, a free text code does not', () => {
    logUnexpectedError({ requestId: 'r' }, Object.assign(new Error('x'), { code: 'ECONNRESET' }));
    logUnexpectedError({ requestId: 'r' }, Object.assign(new Error('x'), { code: 'text with spaces alice' }));

    expect(JSON.stringify(spy.mock.calls)).not.toContain('ECONNRESET');
    expect(JSON.stringify(spy.mock.calls)).not.toContain('spaces');
    expect(spy.mock.calls[0]?.[1]).not.toHaveProperty('code');
  });

  test('the constructor name ends up in the log as errorClass', () => {
    class ConnectionFailure extends Error {}
    logUnexpectedError({ requestId: 'r' }, new ConnectionFailure('x'));

    expect(spy.mock.calls[0]?.[1]).toMatchObject({ errorClass: 'ConnectionFailure' });
  });

  test('no email address, SQL, stack, detail or cause in any argument', () => {
    logUnexpectedError({ requestId: 'req-2', route: '/api/users' }, pgError());

    const logged = JSON.stringify(spy.mock.calls);
    expect(logged).toContain('req-2');
    for (const leak of [
      EMAIL,
      'alice',
      'SELECT',
      'insert into',
      'duplicate key',
      'detail',
      'already exists',
      'stack',
      'at ',
    ]) {
      expect(logged).not.toContain(leak);
    }
    for (const field of ['message', 'query', 'parameters', 'where', 'cause']) {
      expect(logged).not.toContain(`"${field}"`);
    }
  });

  test('non-Error values do not crash and leak nothing', () => {
    for (const value of [`error for ${EMAIL}`, { message: EMAIL, detail: EMAIL }, null, undefined, 42]) {
      spy.mockClear();
      expect(() => {
        logUnexpectedError({ requestId: 'r' }, value);
      }).not.toThrow();
      expect(spy).toHaveBeenCalledOnce();
      expect(JSON.stringify(spy.mock.calls)).not.toContain('alice');
      expect(spy.mock.calls[0]?.[1]).toMatchObject({ errorClass: 'NonError' });
    }
  });

  test('a broken error (throwing getter or Proxy) does not make the function throw', () => {
    const getter = new Error('x');
    Object.defineProperty(getter, 'code', {
      get() {
        throw new Error(EMAIL);
      },
    });
    const proxy = new Proxy(
      {},
      {
        get() {
          throw new Error(EMAIL);
        },
        getPrototypeOf() {
          throw new Error(EMAIL);
        },
        has() {
          throw new Error(EMAIL);
        },
      },
    );

    expect(() => {
      logUnexpectedError({ requestId: 'r' }, getter);
      logUnexpectedError({ requestId: 'r' }, proxy);
    }).not.toThrow();
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls[0]?.[1]).toEqual({ requestId: 'r', errorClass: 'Error' });
    expect(spy.mock.calls[1]?.[1]).toEqual({ requestId: 'r', errorClass: 'NonError' });
    expect(JSON.stringify(spy.mock.calls)).not.toContain('alice');
  });

  test('an AppError code ends up in the log object', () => {
    logUnexpectedError({ requestId: 'r' }, new AppError('LAST_ADMIN'));

    expect(spy.mock.calls[0]?.[1]).toEqual({ requestId: 'r', errorClass: 'AppError', code: 'LAST_ADMIN' });
  });

  test('a throwing console.error does not break the request either', () => {
    spy.mockImplementation(() => {
      throw new Error('stderr closed');
    });

    expect(() => {
      logUnexpectedError({ requestId: 'r' }, new Error('x'));
    }).not.toThrow();
  });
});
