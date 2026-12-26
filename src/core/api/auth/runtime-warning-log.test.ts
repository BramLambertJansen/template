import { setImmediate } from 'node:timers/promises';
import pg from 'pg';
import { afterEach, expect, test, vi } from 'vitest';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import type { SendMail } from '../mail/smtp.ts';
import { defineAccountPaths } from '../../shared/account/paths.ts';
import { createAuth, type Auth } from './auth.ts';
import { createMailing } from './mailing.ts';
import { confirmEmail } from './profile.ts';

// Keep the real pool and its listener while skipping Better Auth's database schema check.
vi.mock('better-auth', () => ({ betterAuth: () => ({}) }));

const origin = 'https://app.example.test';
const oldEmail = 'old@example.test';
const newEmail = 'new@example.test';
const idleLabel = 'auth-database: idle connection lost';
const mailLabel = 'email change: notice to the old address failed';

class DatabaseError extends Error {
  readonly code = '08006';
  readonly detail = oldEmail;
}

class DeliveryError extends Error {
  readonly code = `untrusted detail: ${newEmail}`;
  readonly detail = oldEmail;
}

class WriterPromise extends Promise<undefined> {}

function captureWarnings(write: () => unknown = () => undefined) {
  const warning = vi.fn<(...args: unknown[]) => void>();
  // The plain sink keeps Vitest from attaching a rejection handler to the returned promise.
  vi.stubGlobal('console', {
    ...console,
    warn: (...args: unknown[]) => {
      warning(...args);
      return write();
    },
  });
  return warning;
}

const throwFromWriter = () => {
  throw new Error('writer unavailable');
};

async function withIdleConnection(verify: (emit: (error: Error) => void) => Promise<void> | void): Promise<void> {
  const on = vi.spyOn(pg.Pool.prototype, 'on');
  const auth = createAuth({
    origin,
    databaseUrl: 'postgres://localhost/auth-unit-test',
    secret: 'abcdefghijklmnop0123456789qrstuvwxyz',
    sendInvitation: () => Promise.resolve(),
    paths: defineAccountPaths({}),
    // This test signs nobody in, so the policy is never asked.
    loginRequiresMfa: () => Promise.resolve(false),
  });
  try {
    const index = on.mock.calls.findIndex(([event]) => event === 'error');
    const registration = on.mock.results[index];
    expect(registration?.type).toBe('return');
    if (registration?.type !== 'return') throw new Error('missing pool listener');
    await verify((error) => {
      registration.value.emit('error', error);
    });
  } finally {
    await auth.closePool();
  }
}

function confirmationFixture(sendMail: SendMail) {
  const verifyEmail = vi.fn(() => Promise.resolve());
  const endOpenAccess = vi.fn(() => Promise.resolve());
  const auth = unsafeCast<Auth>(
    {
      api: { verifyEmail },
      claimOnce: () => Promise.resolve(true),
      endOpenAccess,
      mailing: createMailing({ origin, sendMail, paths: defineAccountPaths({}) }),
      $context: Promise.resolve({
        internalAdapter: {
          findUserById: () => Promise.resolve({ email: oldEmail }),
        },
      }),
    },
    'test: only the adapter methods used by email confirmation are implemented',
  );
  const payload = Buffer.from(
    JSON.stringify({
      email: oldEmail,
      updateTo: newEmail,
      requestType: 'change-email-verification',
      exp: Math.floor(Date.now() / 1000) + 60,
    }),
  ).toString('base64url');
  const token = `header.${payload}.${'a'.repeat(43)}`;
  const confirm = () =>
    confirmEmail(auth, { userId: 'u1', sessionId: 'current', name: 'Fixture', token, headers: new Headers() });
  return { confirm, verifyEmail, endOpenAccess };
}

function rejectedDelivery(): Promise<void> {
  return Promise.reject(new DeliveryError(`failed to reach ${oldEmail}`));
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test('veilige-runtime-logging/AC-3: the idle warning carries only the static label and safe database metadata', async () => {
  await withIdleConnection((emit) => {
    const warn = captureWarnings();

    emit(new DatabaseError(`connection to ${oldEmail} failed`));

    expect(warn).toHaveBeenCalledExactlyOnceWith('unexpected error', {
      label: idleLabel,
      errorClass: 'DatabaseError',
      code: '08006',
    });
  });
});

test('veilige-runtime-logging/AC-3: a throwing writer cannot escape the idle connection listener', async () => {
  await withIdleConnection((emit) => {
    captureWarnings(throwFromWriter);

    expect(() => {
      emit(new DatabaseError(oldEmail));
    }).not.toThrow();
  });
});

test('veilige-runtime-logging/AC-3: the idle warning handles a rejected writer promise', async () => {
  await withIdleConnection(async (emit) => {
    const write = WriterPromise.withResolvers<undefined>();
    const then = vi.spyOn(write.promise, 'then');
    captureWarnings(() => {
      write.reject(new Error('writer unavailable'));
      return write.promise;
    });

    try {
      emit(new DatabaseError(oldEmail));
      await Promise.resolve();
      expect(then.mock.calls.some(([, onRejected]) => typeof onRejected === 'function')).toBe(true);
    } finally {
      await write.promise.catch(() => undefined);
    }
  });
});

test.each([
  {
    mode: 'throws',
    deliver: () => {
      throw new DeliveryError(`failed to reach ${oldEmail}`);
    },
  },
  { mode: 'rejects', deliver: rejectedDelivery },
])('veilige-runtime-logging/AC-4: confirmation succeeds and warns safely when delivery $mode', async ({ deliver }) => {
  const warn = captureWarnings();
  const sendMail = vi.fn<SendMail>(deliver);
  const { confirm, verifyEmail, endOpenAccess } = confirmationFixture(sendMail);

  await expect(confirm()).resolves.toBe('nieuw');
  expect(verifyEmail).toHaveBeenCalledBefore(endOpenAccess);
  expect(endOpenAccess).toHaveBeenCalledExactlyOnceWith('u1', 'current');
  expect(endOpenAccess).toHaveBeenCalledBefore(sendMail);
  expect(sendMail).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ to: oldEmail }));
  expect(warn).toHaveBeenCalledExactlyOnceWith('unexpected error', {
    label: mailLabel,
    errorClass: 'DeliveryError',
  });
});

test('veilige-runtime-logging/AC-4: a throwing warning writer does not change confirmation', async () => {
  captureWarnings(throwFromWriter);

  await expect(confirmationFixture(rejectedDelivery).confirm()).resolves.toBe('nieuw');
});

test('veilige-runtime-logging/AC-4: confirmation does not await the warning writer and handles its rejection', async () => {
  const write = WriterPromise.withResolvers<undefined>();
  const then = vi.spyOn(write.promise, 'then');
  captureWarnings(() => write.promise);
  const confirmation = confirmationFixture(rejectedDelivery).confirm();

  try {
    expect(await Promise.race([confirmation, setImmediate()])).toBe('nieuw');
    expect(then.mock.calls.some(([, onRejected]) => typeof onRejected === 'function')).toBe(true);
    write.reject(new Error('writer unavailable'));
  } finally {
    write.resolve(undefined);
    await write.promise.catch(() => undefined);
    await confirmation;
  }
});
