import { expect, test, vi } from 'vitest';
import { createRouteEffects } from './route-effects.ts';

test('effects run after commit and release, cleanup only after rollback', async () => {
  const effects = createRouteEffects();
  const events: string[] = [];
  effects.afterCommit(() => {
    events.push('mail');
    return Promise.resolve();
  });
  effects.afterRollback(() => {
    events.push('cleanup');
    return Promise.resolve();
  });
  expect(
    await effects.run(() => {
      events.push('commit', 'release');
      return Promise.resolve(42);
    }),
  ).toBe(42);
  expect(events).toEqual(['commit', 'release', 'mail']);
});

test('a confirmed rollback compensates in reverse order and keeps the original error', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    const effects = createRouteEffects();
    const events: string[] = [];
    effects.afterCommit(() => {
      events.push('mail');
      return Promise.resolve();
    });
    effects.afterRollback(() => {
      events.push('first');
      return Promise.resolve();
    });
    effects.afterRollback(() => {
      events.push('second');
      return Promise.reject(new Error('cleanup failed'));
    });
    const error = new Error('commit failed');
    effects.onTransactionOutcome('rolledBack');
    await expect(effects.run(() => Promise.reject(error))).rejects.toBe(error);
    expect(events).toEqual(['second', 'first']);
  } finally {
    log.mockRestore();
  }
});

test('an error after commit runs no compensation but does run the other effects', async () => {
  const effects = createRouteEffects();
  const cleanup = vi.fn();
  const other = vi.fn(() => Promise.resolve());
  effects.afterRollback(cleanup);
  effects.afterCommit(() => Promise.reject(new Error('mail failed')));
  effects.afterCommit(other);
  await expect(effects.run(() => Promise.resolve())).rejects.toThrow('mail failed');
  expect(cleanup).not.toHaveBeenCalled();
  expect(other).toHaveBeenCalledOnce();
});

test('an external step that only finishes after a confirmed rollback is still compensated', async () => {
  const effects = createRouteEffects();
  effects.onTransactionOutcome('rolledBack');
  await expect(effects.run(() => Promise.reject(new Error('disconnect')))).rejects.toThrow('disconnect');
  const cleanup = Promise.withResolvers<undefined>();
  const mail = vi.fn();
  effects.afterRollback(() => {
    cleanup.resolve(undefined);
    return Promise.resolve();
  });
  effects.afterCommit(mail);
  await cleanup.promise;
  expect(mail).not.toHaveBeenCalled();
});

test('a failed cleanup after rollback leaks no personal data to the log', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    const effects = createRouteEffects();
    effects.afterRollback(() =>
      Promise.reject(
        Object.assign(new Error('duplicate key value (alice@example.com)'), {
          code: '23505',
          detail: 'Key (email)=(alice@example.com) already exists.',
        }),
      ),
    );
    const error = new Error('commit failed');
    effects.onTransactionOutcome('rolledBack');
    await expect(effects.run(() => Promise.reject(error))).rejects.toBe(error);

    expect(log).toHaveBeenCalledOnce();
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).not.toContain('alice');
    expect(logged).not.toContain('example.com');
    expect(logged).not.toContain('detail');
    expect(logged).not.toContain('already exists');
    expect(logged).not.toContain('"stack"');
    expect(log.mock.calls[0]?.[1]).toMatchObject({ errorClass: 'Error', code: '23505' });
  } finally {
    log.mockRestore();
  }
});
