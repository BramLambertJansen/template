import { afterEach, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { UserId } from '../../shared/ids.ts';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import type { Tx, WithUser } from '../db/types.ts';
import { createRouteEffects } from '../http/route-effects.ts';
import { createOutboundClient } from './create.ts';
import { guardWithUser, OutboundForbiddenError, type OutboundClient } from './index.ts';
import { startFakePartner, type FakePartner } from './testing.ts';

// Spec uitgaande-client, the marker without a database (AC-15 in miniature): a fake withUser with the same signature,
// real createRouteEffects and a real client against the local fake partner (R-EXC-07). "No call": counter 0.

const actor = { userId: UserId.parse('u-marker'), sessionStrength: 'password' } as const;
const ping = { requestId: 'r-marker', method: 'GET', path: '/ping', schema: z.object({ id: z.string() }) } as const;
const pong = { ok: true, status: 200, data: { id: 'pong' } };

// Like withUser: runs work and reports the outcome; on an error first 'rolledBack', then the error passes through.
const fakeWithUser: WithUser = async (_actor, work, options) => {
  try {
    const result = await work(unsafeCast<Tx>({}, 'test: de nep-transactie wordt niet gebruikt'), { role: 'user' });
    options.onTransactionOutcome?.('committed');
    return result;
  } catch (error) {
    options.onTransactionOutcome?.('rolledBack');
    throw error;
  }
};

let partner: FakePartner;
let client: OutboundClient;
const setUp = async () => {
  partner = await startFakePartner({ 'GET /ping': { status: 200, json: { id: 'pong' } } });
  client = createOutboundClient({
    name: 'partner',
    baseUrl: partner.url,
    hosts: ['127.0.0.1'],
    appEnv: 'test',
    log: () => undefined,
  });
};
afterEach(async () => {
  vi.restoreAllMocks();
  await partner.close();
});

describe('uitgaande-client/AC-15: de markering zonder database', () => {
  test('uitgaande-client/AC-15: een aanroep in de work van guardWithUser geeft OutboundForbiddenError, zonder aanroep', async () => {
    await setUp();
    const guarded = guardWithUser(fakeWithUser);

    await expect(guarded(actor, async () => client.call(ping), { requestId: 'r-1' })).rejects.toBeInstanceOf(
      OutboundForbiddenError,
    );
    expect(partner.calls('GET /ping')).toBe(0);
  });

  test('uitgaande-client/AC-15: dezelfde async-functie mag na await guarded(...) wel aanroepen', async () => {
    await setUp();
    const guarded = guardWithUser(fakeWithUser);
    const flow = async () => {
      await guarded(actor, () => Promise.resolve(null), { requestId: 'r-1' });
      return client.call(ping);
    };

    expect(await flow()).toStrictEqual(pong);
    expect(partner.calls('GET /ping')).toBe(1);
  });

  test('uitgaande-client/AC-15: een late afterRollback, vanuit de gemarkeerde handler na de afwijzing geregistreerd, mag aanroepen', async () => {
    await setUp();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const guarded = guardWithUser(fakeWithUser);
    const effects = createRouteEffects({ requestId: 'r-1' });
    const late = Promise.withResolvers<undefined>();
    const cleaned = Promise.withResolvers<unknown>();
    const failure = new Error('handler faalt');

    const run = effects.run(() =>
      guarded(
        actor,
        () => {
          // Starts under the marker and registers only after the rejection of the transaction.
          void (async () => {
            await late.promise;
            effects.afterRollback(async () => {
              // A rejection also ends up in `cleaned`, so the test does not keep waiting.
              cleaned.resolve(await client.call(ping).catch((error: unknown) => error));
            });
          })();
          return Promise.reject(failure);
        },
        { requestId: 'r-1', onTransactionOutcome: effects.onTransactionOutcome },
      ),
    );

    await expect(run).rejects.toBe(failure);
    late.resolve(undefined);
    expect(await cleaned.promise).toStrictEqual(pong);
    expect(partner.calls('GET /ping')).toBe(1);
  });

  test('uitgaande-client/AC-15: een afterCommit-effect dat de client aanroept wordt geweigerd, zonder aanroep', async () => {
    await setUp();
    const effects = createRouteEffects({ requestId: 'r-1' });
    effects.afterCommit(async () => client.call(ping));

    await expect(effects.run(() => Promise.resolve(null))).rejects.toBeInstanceOf(OutboundForbiddenError);
    expect(partner.calls('GET /ping')).toBe(0);
  });
});
