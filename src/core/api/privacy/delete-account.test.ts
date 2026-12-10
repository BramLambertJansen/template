import { describe, expect, test, vi } from 'vitest';
import { UserId } from '../../shared/ids.ts';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import type { Tx } from '../db/types.ts';
import { createPrivacy, defineEraser, type Eraser } from './index.ts';

// Spec privacy, part C ("Registration (core)", privacy/AC-16 and AC-19): ctx.privacy.deleteAccount first runs
// app.delete_account and then every eraser in turn, with the request's tx and the target ID; if one throws, the series
// stops and deleteAccount throws (the route turns it into INTERNAL_ERROR and the tx rolls back). Without a database: a
// fake tx that puts every call in one log. The real behaviour against the database: test/api/account-delete.int.test.ts
function fakeTx(log: string[]): Tx {
  return unsafeCast<Tx>(
    {
      execute: (query: unknown) => {
        log.push(`execute:${JSON.stringify(query).includes('app.delete_account') ? 'app.delete_account' : 'other'}`);
        return Promise.resolve({ rows: [] });
      },
    },
    'test: fake tx that only logs execute, never used as a database',
  );
}

function eraser(name: string, scope: { readonly log: string[]; readonly tx: Tx }, fail = false): Eraser {
  const { log } = scope;
  return defineEraser({
    name,
    run: vi.fn((given: Tx, userId: string) => {
      log.push(`${name}:${userId}:${given === scope.tx ? 'same-tx' : 'other-tx'}`);
      return fail ? Promise.reject(new Error('broken')) : Promise.resolve();
    }),
  });
}

const ACTOR = UserId.parse('u-actor');

describe('privacy/AC-16: deleteAccount', () => {
  test('privacy/AC-16: first app.delete_account, then every eraser in order, with the tx of the request and the target ID', async () => {
    const log: string[] = [];
    const tx = fakeTx(log);
    const scope = { log, tx };
    const privacy = createPrivacy(
      { exporters: [], erasers: [eraser('one', scope), eraser('two', scope)] },
      { tx, userId: ACTOR },
    );

    await privacy.deleteAccount('u-target');

    expect(log).toStrictEqual(['execute:app.delete_account', 'one:u-target:same-tx', 'two:u-target:same-tx']);
  });

  test('privacy/AC-16: an eraser that throws stops the series and makes deleteAccount throw', async () => {
    const log: string[] = [];
    const tx = fakeTx(log);
    const scope = { log, tx };
    const privacy = createPrivacy(
      { exporters: [], erasers: [eraser('broken', scope, true), eraser('after', scope)] },
      { tx, userId: ACTOR },
    );

    await expect(privacy.deleteAccount('u-target')).rejects.toThrow('broken');
    expect(log).toStrictEqual(['execute:app.delete_account', 'broken:u-target:same-tx']);
  });

  test('privacy/AC-16: without erasers only app.delete_account runs', async () => {
    const log: string[] = [];
    const privacy = createPrivacy({ exporters: [], erasers: [] }, { tx: fakeTx(log), userId: ACTOR });

    await privacy.deleteAccount('u-target');

    expect(log).toStrictEqual(['execute:app.delete_account']);
  });
});
