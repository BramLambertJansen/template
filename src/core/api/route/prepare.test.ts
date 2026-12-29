import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { SessionStrength } from '../../shared/can.ts';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import { createWithUser } from '../db/testing.ts';
import { AppError } from '../errors.ts';
import { createApp } from '../http/create-app.ts';
import { parseErrorBody } from '../http/error-body.test-helper.ts';
import { request } from '../http/request.test-helper.ts';
import { defineRoute, errors, fakeDeps, notesContract } from './fixture.test-helper.ts';

// Spec files, AC-30: the route kit in two phases (`defineRoute(contract, handler, { prepare })`). The real
// createWithUser runs over an instrumented pool at the driver boundary (like
// src/core/api/db/with-user-outcome.test.ts), not over the test kit beginTestDb (one fixed connection with savepoints, where "checked-out connections" cannot be
// measured). The pool counts connect and release, follows begin/commit/rollback and counts the calls of
// app.consume_rate_limit; the test sets the role from user_roles.

// Personal data in an error message: never in the response and never in the log.
const SECRET = 'secret alice@example.com select * from users';

interface PoolState {
  readonly outstanding: number;
  readonly transactionOpen: boolean;
  readonly connects: number;
  readonly rateLimitCalls: number;
}

function instrumentedPool(role: string | null, retryAfter: number) {
  const counters = { outstanding: 0, transactionOpen: false, connects: 0, rateLimitCalls: 0 };
  const connect = () => {
    counters.connects += 1;
    counters.outstanding += 1;
    const client = Object.assign(new EventEmitter(), {
      query: (text: string) => {
        if (text.startsWith('begin')) counters.transactionOpen = true;
        if (text === 'commit' || text === 'rollback') counters.transactionOpen = false;
        if (text.includes('consume_rate_limit')) counters.rateLimitCalls += 1;
        let rows: unknown[] = [];
        if (text.includes('current_user')) rows = [{ clean: true }];
        else if (text.startsWith('select role')) rows = role === null ? [] : [{ role }];
        else if (text.includes('consume_rate_limit')) rows = [{ retry_after: retryAfter }];
        return Promise.resolve({ rows });
      },
      release: () => {
        counters.outstanding -= 1;
      },
    });
    return Promise.resolve(client);
  };
  const pool = unsafeCast<Parameters<typeof createWithUser>[0]>(
    { connect },
    'test: pg driver boundary that counts connect and release',
  );
  return { pool, state: (): PoolState => ({ ...counters }) };
}

interface Seen {
  prepareCalls: number;
  handlerCalls: number;
  atPrepare: PoolState | undefined;
  prepareCtx: unknown;
}

interface Options {
  readonly role: string | null;
  readonly sessionStrength?: SessionStrength;
  readonly retryAfter?: number;
  // What prepare does: succeed with a value or fail with STORAGE_UNAVAILABLE.
  readonly prepare?: 'succeeds' | 'fails' | 'plain-error';
  // Whether the handler calls ctx.prepared().
  readonly usesPrepared?: boolean;
}

function scenario({
  role,
  sessionStrength = 'password',
  retryAfter = 0,
  prepare = 'succeeds',
  usesPrepared = true,
}: Options) {
  const db = instrumentedPool(role, retryAfter);
  const seen: Seen = { prepareCalls: 0, handlerCalls: 0, atPrepare: undefined, prepareCtx: undefined };
  const route = defineRoute(
    notesContract,
    async (ctx) => {
      seen.handlerCalls += 1;
      const prepared: unknown = usesPrepared ? await ctx.prepared() : 'not asked';
      return { id: ctx.input.id, by: typeof prepared === 'string' ? prepared : 'unknown' };
    },
    {
      prepare: (ctx) => {
        seen.prepareCalls += 1;
        seen.atPrepare = db.state();
        seen.prepareCtx = ctx;
        if (prepare === 'plain-error') return Promise.reject(new Error(SECRET));
        return prepare === 'fails'
          ? Promise.reject(new AppError('STORAGE_UNAVAILABLE'))
          : Promise.resolve('from-prepare');
      },
    },
  );
  const deps = fakeDeps({ role: 'user', sessionStrength });
  const app = createApp({
    appOrigin: 'http://localhost:5173',
    auth: deps.auth,
    withUser: createWithUser(db.pool),
    routes: [route],
    errors,
  });
  return { app, db, seen };
}

async function outcome(response: Response): Promise<[number, string]> {
  const body: unknown = await response.json();
  return [response.status, response.ok ? 'ok' : parseErrorBody(body).code];
}

describe('files/AC-30: a route with prepare', () => {
  test('files/AC-30: during prepare there is no open transaction and the request holds no connection from the pool', async () => {
    const t = scenario({ role: 'user' });

    const response = await request(t.app, '/api/notes/n1');

    expect(await response.json()).toStrictEqual({ id: 'n1', by: 'from-prepare' });
    expect(t.seen.prepareCalls).toBe(1);
    expect(t.seen.atPrepare).toMatchObject({ outstanding: 0, transactionOpen: false });
    // The first withUser (only the rate limit) is done and the second has not started yet.
    expect(t.seen.atPrepare?.connects).toBe(1);
  });

  test('files/AC-30: after the request all connections are released after exactly two withUser calls', async () => {
    const t = scenario({ role: 'user' });

    await request(t.app, '/api/notes/n1');

    expect(t.db.state()).toStrictEqual({ outstanding: 0, transactionOpen: false, connects: 2, rateLimitCalls: 1 });
  });

  test('files/AC-30: the rate limit counts exactly once per request, also when prepare fails or the role is missing', async () => {
    const running = scenario({ role: 'user' });
    const failing = scenario({ role: 'user', prepare: 'fails' });
    const withoutRole = scenario({ role: null, prepare: 'fails' });

    for (const t of [running, failing, withoutRole]) await request(t.app, '/api/notes/n1');

    expect(running.db.state().rateLimitCalls).toBe(1);
    expect(failing.db.state().rateLimitCalls).toBe(1);
    expect(withoutRole.db.state().rateLimitCalls).toBe(1);
  });

  test('files/AC-30: a blocked rate limit gives RATE_LIMITED before prepare and without a second connection', async () => {
    const t = scenario({ role: 'user', retryAfter: 7 });

    const response = await request(t.app, '/api/notes/n1');

    expect(await outcome(response)).toStrictEqual([429, 'RATE_LIMITED']);
    expect(t.seen.prepareCalls).toBe(0);
    expect(t.seen.handlerCalls).toBe(0);
    expect(t.db.state().connects).toBe(1);
  });

  test('files/AC-30: invalid input gives VALIDATION before prepare', async () => {
    const t = scenario({ role: 'user' });

    const response = await request(t.app, '/api/notes/n1?extra=1');

    expect(await outcome(response)).toStrictEqual([400, 'VALIDATION']);
    expect(t.seen.prepareCalls).toBe(0);
    expect(t.seen.handlerCalls).toBe(0);
    // The rate limit did count (spec rate-limit: an invalid request counts too).
    expect(t.db.state().rateLimitCalls).toBe(1);
  });

  test('files/AC-30: prepare gets input, actor without role and services, and nothing of the transaction', async () => {
    const t = scenario({ role: 'user' });

    await request(t.app, '/api/notes/n1');

    expect(t.seen.prepareCtx).toMatchObject({
      input: { id: 'n1' },
      actor: { userId: 'u1', sessionStrength: 'password' },
    });
    expect(t.seen.prepareCtx).toHaveProperty('services');
    expect(t.seen.prepareCtx).not.toHaveProperty('tx');
    expect(t.seen.prepareCtx).not.toHaveProperty('actor.role');
  });

  test('files/AC-30: a user without a role gets FORBIDDEN and not STORAGE_UNAVAILABLE, also when prepare fails', async () => {
    const t = scenario({ role: null, prepare: 'fails' });

    const response = await request(t.app, '/api/notes/n1');

    expect(await outcome(response)).toStrictEqual([403, 'FORBIDDEN']);
    expect(t.seen.prepareCalls).toBe(1);
    expect(t.seen.handlerCalls).toBe(0);
  });

  test('files/AC-30: an admin without MFA gets MFA_REQUIRED and not STORAGE_UNAVAILABLE, also when prepare fails', async () => {
    const t = scenario({ role: 'admin', sessionStrength: 'password', prepare: 'fails' });

    const response = await request(t.app, '/api/notes/n1');

    expect(await outcome(response)).toStrictEqual([403, 'MFA_REQUIRED']);
    expect(t.seen.prepareCalls).toBe(1);
    expect(t.seen.handlerCalls).toBe(0);
  });

  test('files/AC-30: an admin with MFA and a failing prepare only gets STORAGE_UNAVAILABLE when the handler calls ctx.prepared()', async () => {
    const t = scenario({ role: 'admin', sessionStrength: 'mfa', prepare: 'fails' });

    const response = await request(t.app, '/api/notes/n1');

    expect(await outcome(response)).toStrictEqual([503, 'STORAGE_UNAVAILABLE']);
    expect(t.seen.handlerCalls).toBe(1);
  });

  test('files/AC-30: an error from prepare does not reach the response when the handler does not call ctx.prepared()', async () => {
    const t = scenario({ role: 'user', prepare: 'fails', usesPrepared: false });

    const response = await request(t.app, '/api/notes/n1');

    expect(response.status).toBe(200);
    expect(await response.json()).toStrictEqual({ id: 'n1', by: 'not asked' });
    expect(t.seen.prepareCalls).toBe(1);
  });

  test('files/AC-30: the error body of a failing prepare is only { code, requestId }', async () => {
    const t = scenario({ role: 'user', prepare: 'fails' });

    const response = await request(t.app, '/api/notes/n1');

    // parseErrorBody is strict: an extra field or an empty requestId makes it fail.
    const body = parseErrorBody(await response.json());
    expect(body.code).toBe('STORAGE_UNAVAILABLE');
    expect(Object.keys(body).toSorted()).toStrictEqual(['code', 'requestId']);
  });
});

describe('files/AC-30: an error from prepare the handler does not pick up', () => {
  const spy = vi.spyOn(console, 'error');
  beforeEach(() => {
    spy.mockImplementation(() => undefined);
  });
  afterEach(() => {
    spy.mockReset();
  });

  test('files/AC-30: an ordinary Error gives one log line through logUnexpectedError (only the allowlist) and leaks nothing into the response', async () => {
    const t = scenario({ role: 'user', prepare: 'plain-error', usesPrepared: false });

    const response = await request(t.app, '/api/notes/n1');

    expect(response.status).toBe(200);
    expect(JSON.stringify(await response.json())).not.toContain(SECRET);
    expect(spy).toHaveBeenCalledOnce();
    const call: readonly unknown[] = spy.mock.calls[0] ?? [];
    const [first, entry, ...rest] = call;
    expect(first).toBe('unexpected error');
    expect(rest).toStrictEqual([]);
    expect(entry).toMatchObject({ errorClass: 'Error' });
    const keys = typeof entry === 'object' && entry !== null ? Object.keys(entry) : [];
    for (const key of keys) expect(['requestId', 'route', 'errorClass', 'code', 'label']).toContain(key);
    expect(JSON.stringify(spy.mock.calls)).not.toContain(SECRET);
    expect(JSON.stringify(spy.mock.calls)).not.toContain('.ts:');
  });

  test('files/AC-30: an AppError not picked up logs nothing', async () => {
    const t = scenario({ role: 'user', prepare: 'fails', usesPrepared: false });

    const response = await request(t.app, '/api/notes/n1');

    expect(response.status).toBe(200);
    expect(spy).not.toHaveBeenCalled();
  });

  test('files/AC-30: an ordinary Error the handler does pick up gives INTERNAL_ERROR with only { code, requestId }', async () => {
    const t = scenario({ role: 'user', prepare: 'plain-error' });

    const response = await request(t.app, '/api/notes/n1');

    expect(response.status).toBe(500);
    const body = parseErrorBody(await response.json());
    expect(body.code).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(body)).not.toContain(SECRET);
    expect(JSON.stringify(spy.mock.calls)).not.toContain(SECRET);
  });
});

describe('files/AC-30: a route without prepare behaves as before', () => {
  test('files/AC-30: one withUser call with the rate limit in it, and ctx.prepared does not exist', async () => {
    const db = instrumentedPool('user', 0);
    let keys: string[] = [];
    const route = defineRoute(notesContract, (ctx) => {
      keys = Object.keys(ctx);
      return { id: ctx.input.id, by: ctx.actor.name };
    });
    const deps = fakeDeps({ role: 'user', sessionStrength: 'password' });
    const app = createApp({
      appOrigin: 'http://localhost:5173',
      auth: deps.auth,
      withUser: createWithUser(db.pool),
      routes: [route],
      errors,
    });

    const response = await request(app, '/api/notes/n1');

    expect(await response.json()).toStrictEqual({ id: 'n1', by: 'Test' });
    expect(db.state()).toStrictEqual({ outstanding: 0, transactionOpen: false, connects: 1, rateLimitCalls: 1 });
    expect(keys).not.toContain('prepared');
  });
});
