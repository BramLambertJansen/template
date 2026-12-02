import { describe, expect, test, vi } from 'vitest';
import { UserId } from '../../shared/ids.ts';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import type { Tx } from '../db/types.ts';
import { createPrivacy, defineEraser, type Eraser } from './index.ts';

// Spec privacy, deel C ("Registratie (core)", privacy/AC-16 en AC-19): ctx.privacy.deleteAccount draait eerst
// app.delete_account en daarna elke verwijderaar na elkaar, met de tx van het request en het doel-ID; gooit er één, dan stopt
// de rij en gooit deleteAccount (de route maakt er INTERNAL_ERROR van en de tx rolt terug). Zonder database: een nep-tx die
// elke aanroep in één logboek zet. De echte werking tegen de database staat in test/api/account-delete.int.test.ts.
function fakeTx(log: string[]): Tx {
  return unsafeCast<Tx>(
    {
      execute: (query: unknown) => {
        log.push(`execute:${JSON.stringify(query).includes('app.delete_account') ? 'app.delete_account' : 'anders'}`);
        return Promise.resolve({ rows: [] });
      },
    },
    'test: nep-tx die alleen execute logt, nooit gebruikt als database',
  );
}

function eraser(name: string, scope: { readonly log: string[]; readonly tx: Tx }, fail = false): Eraser {
  const { log } = scope;
  return defineEraser({
    name,
    run: vi.fn((given: Tx, userId: string) => {
      log.push(`${name}:${userId}:${given === scope.tx ? 'zelfde-tx' : 'andere-tx'}`);
      return fail ? Promise.reject(new Error('kapot')) : Promise.resolve();
    }),
  });
}

const ACTOR = UserId.parse('u-actor');

describe('privacy/AC-16: deleteAccount', () => {
  test('privacy/AC-16: eerst app.delete_account, dan elke verwijderaar in volgorde, met de tx van het request en het doel-ID', async () => {
    const log: string[] = [];
    const tx = fakeTx(log);
    const scope = { log, tx };
    const privacy = createPrivacy(
      { exporters: [], erasers: [eraser('een', scope), eraser('twee', scope)] },
      { tx, userId: ACTOR },
    );

    await privacy.deleteAccount('u-doel');

    expect(log).toStrictEqual(['execute:app.delete_account', 'een:u-doel:zelfde-tx', 'twee:u-doel:zelfde-tx']);
  });

  test('privacy/AC-16: een verwijderaar die gooit stopt de rij en laat deleteAccount gooien', async () => {
    const log: string[] = [];
    const tx = fakeTx(log);
    const scope = { log, tx };
    const privacy = createPrivacy(
      { exporters: [], erasers: [eraser('kapot', scope, true), eraser('daarna', scope)] },
      { tx, userId: ACTOR },
    );

    await expect(privacy.deleteAccount('u-doel')).rejects.toThrow('kapot');
    expect(log).toStrictEqual(['execute:app.delete_account', 'kapot:u-doel:zelfde-tx']);
  });

  test('privacy/AC-16: zonder verwijderaars draait alleen app.delete_account', async () => {
    const log: string[] = [];
    const privacy = createPrivacy({ exporters: [], erasers: [] }, { tx: fakeTx(log), userId: ACTOR });

    await privacy.deleteAccount('u-doel');

    expect(log).toStrictEqual(['execute:app.delete_account']);
  });
});
