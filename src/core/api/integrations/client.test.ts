import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { UserId } from '../../shared/ids.ts';
import { INTEGRATION_SWITCH_MAX_AGE_MS } from '../../shared/limits.ts';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import type { Tx, WithUser } from '../db/types.ts';
import { AppError } from '../errors.ts';
import { createOutboundClient } from '../outbound/create.ts';
import { guardWithUser, OutboundForbiddenError, OutboundUsageError, type OutboundLogEntry } from '../outbound/index.ts';
import { startFakePartner, type FakePartner } from '../outbound/testing.ts';
import { readSwitch, registerIntegrations, type IntegrationClient, type SwitchReading } from './index.ts';

// Spec koppelingsregister, unit part of AC-2 and AC-5: the read (only under the marker) and the order of the checks
// in IntegrationClient.call, against the local fake partner (R-EXC-07). "No call" = counter 0. The state comes
// from a simulated readIntegrationSwitch (src/core/api/db/integration-switch.ts); the real read in withUser is proven
// by the integration tests in test/integrations/.

const db = vi.hoisted(() => {
  const reads: string[] = [];
  return { states: new Map<string, boolean>(), reads };
});
vi.mock('../db/integration-switch.ts', () => ({
  readIntegrationSwitch: (_tx: unknown, name: string): Promise<boolean> => {
    db.reads.push(name);
    return Promise.resolve(db.states.get(name) ?? false);
  },
}));

const actor = { userId: UserId.parse('u-integration'), sessionStrength: 'password' } as const;
const fakeTx = unsafeCast<Tx>({}, 'test: readIntegrationSwitch is simulated, the transaction is not used');

// Like withUser, without a database: runs work with a fake transaction.
const fakeWithUser: WithUser = async (_actor, work) => work(fakeTx, { role: 'user' });
const guarded = guardWithUser(fakeWithUser);

// A read as a route makes it: inside withUser, so under the marker.
const readingOf = async (name: string): Promise<SwitchReading> =>
  guarded(actor, async (tx) => readSwitch(tx, name), { requestId: 'r-reading' });

const TRAITS = {
  auth: 'none',
  direction: ['read'],
  cadence: ['on-demand'],
  sensitivity: 'normal',
  cost: 'free',
  source: 'partner',
} as const;

const item = z.object({ id: z.string() }).strict();
const request = {
  requestId: 'r-1',
  method: 'GET',
  path: '/items/:id',
  params: { id: 'i-1' },
  schema: item,
} as const;

const FIELDS = [
  'attempt',
  'durationMs',
  'method',
  'outbound',
  'outcome',
  'path',
  'requestId',
  'retry',
  'status',
  'time',
];

let partner: FakePartner;
let client: IntegrationClient;
let lines: OutboundLogEntry[];
beforeEach(async () => {
  db.states.clear();
  db.reads.length = 0;
  lines = [];
  partner = await startFakePartner({ 'GET /items/i-1': { status: 200, json: { id: 'i-1' } } });
  const integrations = registerIntegrations([
    { name: 'partner', hosts: ['127.0.0.1'], traits: TRAITS },
    { name: 'other', hosts: ['127.0.0.1'], traits: TRAITS },
  ]);
  client = integrations.client('partner', {
    baseUrl: partner.url,
    appEnv: 'test',
    log: (entry) => {
      lines.push(entry);
    },
  });
});
afterEach(async () => {
  vi.restoreAllMocks();
  await partner.close();
});

// The error of a rejected call (null if it succeeds).
async function failure(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (reason: unknown) => reason,
  );
}

describe('koppelingsregister: readSwitch reads only under the marker', () => {
  test('koppelingsregister/AC-5: readSwitch outside withUser gives OutboundUsageError, without a reading', async () => {
    await expect(readSwitch(fakeTx, 'partner')).rejects.toBeInstanceOf(OutboundUsageError);
    expect(db.reads).toStrictEqual([]);
  });

  test('koppelingsregister: readSwitch in withUser gives the name and state of readIntegrationSwitch', async () => {
    db.states.set('partner', true);

    const on = await readingOf('partner');
    const off = await readingOf('other');

    expect([on.name, on.enabled]).toStrictEqual(['partner', true]);
    expect([off.name, off.enabled]).toStrictEqual(['other', false]);
    expect(db.reads).toStrictEqual(['partner', 'other']);
  });
});

describe('koppelingsregister/AC-2: switch off gives UPSTREAM_UNAVAILABLE without a call', () => {
  test('koppelingsregister/AC-2: switch off: UPSTREAM_UNAVAILABLE, no call, one log line DISABLED with attempt 0 and status null', async () => {
    const reading = await readingOf('partner');
    expect(reading.enabled).toBe(false);

    const error = await failure(client.call(reading, request));

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'UPSTREAM_UNAVAILABLE', cause: undefined });
    expect(partner.requests).toHaveLength(0);
    expect(lines).toHaveLength(1);
    expect(Object.keys(lines[0] ?? {}).sort()).toStrictEqual(FIELDS);
    expect(lines[0]).toMatchObject({
      requestId: 'r-1',
      outbound: 'partner',
      method: 'GET',
      path: '/items/:id',
      status: null,
      attempt: 0,
      outcome: 'DISABLED',
      retry: false,
    });
  });

  // Edge case: even with the switch off, call checks the template first, so a query secret never ends up in the log.
  test('koppelingsregister/AC-2: switch off with an invalid template (/items?token=secret): the same usage error as the plain client, no log line', async () => {
    const reading = await readingOf('partner');
    expect(reading.enabled).toBe(false);
    const invalid = { requestId: 'r-1', method: 'GET', path: '/items?token=secret', schema: item } as const;
    const plain = createOutboundClient({
      name: 'partner',
      baseUrl: partner.url,
      hosts: ['127.0.0.1'],
      appEnv: 'test',
      log: () => undefined,
    });
    const expected = await failure(plain.call(invalid));
    expect(expected).toBeInstanceOf(OutboundUsageError);

    const error = await failure(client.call(reading, invalid));

    expect(error).toBeInstanceOf(OutboundUsageError);
    expect(error).toMatchObject({ message: expected instanceof Error ? expected.message : '' });
    expect(partner.requests).toHaveLength(0);
    expect(lines).toHaveLength(0);
    expect(JSON.stringify(lines)).not.toContain('token');
  });

  test('koppelingsregister/AC-2: switch on: the plain client makes the call', async () => {
    db.states.set('partner', true);
    const reading = await readingOf('partner');

    expect(await client.call(reading, request)).toStrictEqual({ ok: true, status: 200, data: { id: 'i-1' } });
    expect(partner.calls('GET /items/i-1')).toBe(1);
    expect(lines.map((line) => line.outcome)).toStrictEqual(['OK']);
  });
});

describe('koppelingsregister/AC-5: a reading that is not valid gives OutboundUsageError, without a call', () => {
  test('koppelingsregister/AC-5: a reading of another integration', async () => {
    db.states.set('other', true);
    const reading = await readingOf('other');

    await expect(client.call(reading, request)).rejects.toBeInstanceOf(OutboundUsageError);
    expect(partner.requests).toHaveLength(0);
    expect(lines).toHaveLength(0);
  });

  test('koppelingsregister/AC-5: a reading older than INTEGRATION_SWITCH_MAX_AGE_MS', async () => {
    db.states.set('partner', true);
    const reading = await readingOf('partner');
    const now = performance.now.bind(performance);
    vi.spyOn(performance, 'now').mockImplementation(() => now() + INTEGRATION_SWITCH_MAX_AGE_MS + 1);

    await expect(client.call(reading, request)).rejects.toBeInstanceOf(OutboundUsageError);
    expect(partner.requests).toHaveLength(0);
    expect(lines).toHaveLength(0);
  });

  test('koppelingsregister/AC-5: a reading within the limit is still valid (OV-3)', async () => {
    db.states.set('partner', true);
    const reading = await readingOf('partner');
    const now = performance.now.bind(performance);
    vi.spyOn(performance, 'now').mockImplementation(() => now() + INTEGRATION_SWITCH_MAX_AGE_MS - 5000);

    expect(await client.call(reading, request)).toStrictEqual({ ok: true, status: 200, data: { id: 'i-1' } });
    expect(partner.calls('GET /items/i-1')).toBe(1);
  });

  test('koppelingsregister/AC-5: an old reading that is off gives OutboundUsageError, not DISABLED (check 2 before 3)', async () => {
    const reading = await readingOf('partner');
    const now = performance.now.bind(performance);
    vi.spyOn(performance, 'now').mockImplementation(() => now() + INTEGRATION_SWITCH_MAX_AGE_MS + 1);

    await expect(client.call(reading, request)).rejects.toBeInstanceOf(OutboundUsageError);
    expect(partner.requests).toHaveLength(0);
    expect(lines).toHaveLength(0);
  });

  test.each([
    ['a copy of a real reading', (real: SwitchReading) => ({ ...real })],
    ['a copy with the switch set to on', (real: SwitchReading) => ({ ...real, enabled: true })],
    ['an object with the same name and state', (real: SwitchReading) => ({ name: real.name, enabled: true })],
  ])('koppelingsregister/AC-5: a forged object (%s)', async (_label, forge) => {
    const real = await readingOf('partner');
    const forged = unsafeCast<SwitchReading>(forge(real), 'test: a reading that core did not make');

    await expect(client.call(forged, request)).rejects.toBeInstanceOf(OutboundUsageError);
    expect(partner.requests).toHaveLength(0);
    expect(lines).toHaveLength(0);
  });
});

describe('koppelingsregister/AC-5: under the marker OutboundForbiddenError first', () => {
  test.each([
    ['a reading that is off', false],
    ['a reading that is on', true],
  ])(
    'koppelingsregister/AC-5: call in withUser with %s gives OutboundForbiddenError, without a call',
    async (_label, on) => {
      db.states.set('partner', on);
      const reading = await readingOf('partner');

      const error = await failure(guarded(actor, async () => client.call(reading, request), { requestId: 'r-in' }));

      expect(error).toBeInstanceOf(OutboundForbiddenError);
      expect(partner.requests).toHaveLength(0);
      expect(lines).toHaveLength(0);
    },
  );

  test('koppelingsregister/AC-5: call in withUser with a forged object or another integration gives OutboundForbiddenError', async () => {
    const other = await readingOf('other');
    const forged = unsafeCast<SwitchReading>({ ...other, name: 'partner' }, 'test: a reading that core did not make');

    for (const reading of [other, forged]) {
      const error = await failure(guarded(actor, async () => client.call(reading, request), { requestId: 'r-in' }));
      expect(error).toBeInstanceOf(OutboundForbiddenError);
    }
    expect(partner.requests).toHaveLength(0);
    expect(lines).toHaveLength(0);
  });
});
