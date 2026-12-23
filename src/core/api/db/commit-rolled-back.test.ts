import { EventEmitter } from 'node:events';
import type { Pool } from 'pg';
import { afterEach, expect, test, vi } from 'vitest';
import { UserId } from '../../shared/ids.ts';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import { createApp } from '../http/create-app.ts';
import { parseErrorBody } from '../http/error-body.test-helper.ts';
import { request } from '../http/request.test-helper.ts';
import { defineRoute, errors, fakeDeps, notesContract } from '../route/fixture.test-helper.ts';
import { CommitRolledBackError } from './commit.ts';
import { createWithJob } from './with-job.ts';
import { createWithUser } from './with-user.ts';

afterEach(() => vi.restoreAllMocks());

// Fault injection at the driver boundary (like with-user-outcome.test.ts): Postgres answers the commit with number
// `rolledBackCommit` with the command ROLLBACK, without an error. `events` records the queries and the release.
function fakePool(rolledBackCommit: number, events: string[] = []): Pool {
  let commits = 0;
  const client = Object.assign(new EventEmitter(), {
    query: (text: string) => {
      events.push(text);
      let command = 'SELECT';
      if (text === 'commit') {
        commits += 1;
        command = commits === rolledBackCommit ? 'ROLLBACK' : 'COMMIT';
      }
      // The last two answer the role check and the try-lock of withJob.
      const rows = text.includes('current_user = session_user as clean')
        ? [{ clean: true }]
        : text.startsWith('select role')
          ? [{ role: 'user' }]
          : text.includes('current_user')
            ? [{ ok: true }]
            : text.includes('pg_try_advisory_xact_lock')
              ? [{ locked: true }]
              : [];
      return Promise.resolve({ command, rows });
    },
    release: (destroy: boolean) => {
      events.push(`release:${String(destroy)}`);
    },
  });
  return unsafeCast<Pool>(
    { connect: () => Promise.resolve(client) },
    'test: pg driver boundary that answers a commit with ROLLBACK',
  );
}

test('veilige-runtime-logging/AC-7: a route whose commit became a rollback answers 500 and logs one line', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const deps = fakeDeps({ role: 'user', sessionStrength: 'password' });
  // Commit 1 is the rate-limit count, commit 2 the transaction of the handler.
  const app = createApp({
    appOrigin: 'http://localhost:5173',
    auth: deps.auth,
    withUser: createWithUser(fakePool(2)),
    routes: [defineRoute(notesContract, (ctx) => Promise.resolve({ id: ctx.input.id, by: 'handler' }))],
    errors,
  });

  const response = await request(app, '/api/notes/n1');
  const body: unknown = await response.json();

  expect(response.status).toBe(500);
  expect(parseErrorBody(body).code).toBe('INTERNAL_ERROR');
  expect(log).toHaveBeenCalledOnce();
  expect(log.mock.calls[0]?.[1]).toMatchObject({
    errorClass: 'CommitRolledBackError',
    requestId: parseErrorBody(body).requestId,
  });
});

test('veilige-runtime-logging/AC-8: a rate-limit count whose commit became a rollback fails before the work', async () => {
  const work = vi.fn(() => Promise.resolve());
  const result = createWithUser(fakePool(1))(
    { userId: UserId.parse('commit-user'), sessionStrength: 'password' },
    work,
    { requestId: 'commit-request', rateLimit: { bucket: 'read', windowSeconds: 60, max: 10 } },
  );

  await expect(result).rejects.toBeInstanceOf(CommitRolledBackError);
  expect(work).not.toHaveBeenCalled();
});

// The same error class thrown by the work: the own commit never ran, so the transaction is still open.
const thrownByWork = () => Promise.reject(new CommitRolledBackError());

test('veilige-runtime-logging/AC-8: withUser rolls back before the release when the work throws the error', async () => {
  const events: string[] = [];
  const result = createWithUser(fakePool(0, events))(
    { userId: UserId.parse('commit-user'), sessionStrength: 'password' },
    thrownByWork,
    { requestId: 'commit-request' },
  );

  await expect(result).rejects.toBeInstanceOf(CommitRolledBackError);
  expect(events.slice(-2)).toStrictEqual(['rollback', 'release:false']);
});

test('veilige-runtime-logging/AC-8: withJob rolls back before the release when the work throws the error', async () => {
  const events: string[] = [];
  const result = createWithJob(fakePool(0, events))({ name: 'test.commit', key: 100 }, thrownByWork);

  await expect(result).rejects.toBeInstanceOf(CommitRolledBackError);
  expect(events.slice(-2)).toStrictEqual(['rollback', 'release:false']);
});
