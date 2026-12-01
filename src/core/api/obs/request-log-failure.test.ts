import { setImmediate } from 'node:timers/promises';
import { expect, test, vi } from 'vitest';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import { AppError } from '../errors.ts';
import { createApp } from '../http/create-app.ts';
import { request } from '../http/request.test-helper.ts';
import { defineRoute, errors, fakeDeps, notesContract } from '../route/fixture.test-helper.ts';
import { writeJsonLine, type RequestLog } from './request-log.ts';

const notes = defineRoute(notesContract, ({ input, actor }) => {
  if (input.id === 'locked') throw new AppError('NOTE_LOCKED');
  return { id: input.id, by: actor.name };
});

function loggedRequest(path: string, log: RequestLog): Promise<Response> {
  const deps = fakeDeps({ role: 'user', sessionStrength: 'password' });
  const app = createApp({ auth: deps.auth, withUser: deps.withUser, routes: [notes], errors, log });
  return request(app, path);
}

async function expectResponse(response: Response, status: number): Promise<void> {
  const requestId = response.headers.get('x-request-id');
  expect(response.status).toBe(status);
  expect(requestId).toMatch(/^[0-9a-f-]{36}$/);
  expect(await response.json()).toStrictEqual(
    status === 200 ? { id: 'available', by: 'Test' } : { code: 'NOTE_LOCKED', requestId },
  );
}

// Observe rejection handling before the test itself attaches cleanup. A promise subclass also exposes handling through await.
class WriterPromise extends Promise<undefined> {}

function asyncWriter(write: () => Promise<undefined>): RequestLog {
  return unsafeCast<RequestLog>(write, 'test: a JavaScript logger can return a promise through the void callback type');
}

test('veilige-runtime-logging/AC-1: stdout rejections are handled through the default writer', async () => {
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
    await expectResponse(await loggedRequest('/api/notes/available', writeJsonLine), 200);
    expect(then.mock.calls.some(([, onRejected]) => typeof onRejected === 'function')).toBe(true);
    write.reject(new Error('stdout unavailable'));
  } finally {
    write.resolve(undefined);
    await write.promise.catch(() => undefined);
    vi.unstubAllGlobals();
  }
});

test.each([
  { path: '/api/notes/available', status: 200 },
  { path: '/api/notes/locked', status: 409 },
])(
  'veilige-runtime-logging/AC-1: a throwing writer preserves status $status, the body and request ID',
  async ({ path, status }) => {
    const report = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const log = vi.fn<RequestLog>(() => {
      throw new Error('writer unavailable');
    });

    try {
      const response = await loggedRequest(path, log);
      await expectResponse(response, status);
      expect(log).toHaveBeenCalledOnce();
      const entry = log.mock.calls[0]?.[0];
      expect(entry).toMatchObject({
        requestId: response.headers.get('x-request-id'),
        method: 'GET',
        route: '/api/notes/:id',
        status,
        userId: 'u1',
      });
      expect(entry?.time).toBeTypeOf('string');
      expect(entry?.durationMs).toBeTypeOf('number');
      expect(entry?.dbMs).toBeTypeOf('number');
      expect(report).not.toHaveBeenCalled();
    } finally {
      report.mockRestore();
    }
  },
);

test.each([
  { path: '/api/notes/available', status: 200 },
  { path: '/api/notes/locked', status: 409 },
])(
  'veilige-runtime-logging/AC-1: an asynchronously failing writer preserves status $status and its rejection is handled',
  async ({ path, status }) => {
    const failure = WriterPromise.withResolvers<undefined>();
    const then = vi.spyOn(failure.promise, 'then');
    const log = asyncWriter(() => {
      failure.reject(new Error('writer unavailable'));
      return failure.promise;
    });

    try {
      await expectResponse(await loggedRequest(path, log), status);
      expect(then.mock.calls.some(([, onRejected]) => typeof onRejected === 'function')).toBe(true);
    } finally {
      await failure.promise.catch(() => undefined);
    }
  },
);

test('veilige-runtime-logging/AC-1: a pending write does not hold the response', async () => {
  const write = Promise.withResolvers<undefined>();
  const response = loggedRequest(
    '/api/notes/available',
    asyncWriter(() => write.promise),
  );

  try {
    const result = await Promise.race([response, setImmediate()]);
    expect(result?.status).toBe(200);
  } finally {
    write.resolve(undefined);
    await response;
  }
});
