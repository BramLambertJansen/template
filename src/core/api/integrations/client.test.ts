import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { UserId } from '../../shared/ids.ts';
import { INTEGRATION_SWITCH_MAX_AGE_MS } from '../../shared/limits.ts';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import type { Tx, WithUser } from '../db/types.ts';
import { AppError } from '../errors.ts';
import type * as OutboundCreate from '../outbound/create.ts';
import { createOutboundClient } from '../outbound/create.ts';
import { guardWithUser, OutboundForbiddenError, OutboundUsageError, type OutboundLogEntry } from '../outbound/index.ts';
import { startFakePartner, type FakePartner } from '../outbound/testing.ts';
import type { OutboundClient, OutboundRequest, OutboundResult } from '../outbound/types.ts';
import { createIntegrationClient } from './client.ts';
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

// Records every request the outbound client gets and passes it on to the real one (koppelingsregister/AC-17).
const outboundSpy = vi.hoisted(() => ({ requests: new Array<object>() }));
vi.mock('../outbound/create.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof OutboundCreate>();
  return {
    ...actual,
    createOutboundClient: (config: Parameters<typeof actual.createOutboundClient>[0]): OutboundClient => {
      const real = actual.createOutboundClient(config);
      return {
        call: async <S extends z.ZodType, const E extends number = never>(
          sent: OutboundRequest<S, E>,
        ): Promise<OutboundResult<S, E>> => {
          outboundSpy.requests.push(sent);
          return real.call(sent);
        },
      };
    },
  };
});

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
  outboundSpy.requests.length = 0;
  lines = [];
  const ok = { status: 200, json: { id: 'i-1' } };
  partner = await startFakePartner({
    'GET /items/i-1': ok,
    'HEAD /items/i-1': { status: 200 },
    'POST /items/i-1': ok,
    'PUT /items/i-1': ok,
    'PATCH /items/i-1': ok,
    'DELETE /items/i-1': ok,
    'POST /search': { status: 503 },
  });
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

// Spec koppelingsregister, Direction (AC-16 to AC-25): without `write` in traits.direction only GET, HEAD and a POST
// with `onlyReads: true`. The integration here has `direction: ['read']` and the reading is on, unless stated otherwise.

const post = { ...request, method: 'POST', body: { term: 'abc' } } as const;
const OK_RESULT = { ok: true, status: 200, data: { id: 'i-1' } };

async function readingOn(): Promise<SwitchReading> {
  db.states.set('partner', true);
  return readingOf('partner');
}

// The refusal of the direction check: usage error that names `direction`, without a call and without a log line.
function expectDirectionError(error: unknown): void {
  expect(error).toBeInstanceOf(OutboundUsageError);
  expect(error).toHaveProperty('message', expect.stringContaining('direction'));
  expect(partner.requests).toHaveLength(0);
  expect(lines).toHaveLength(0);
}

describe('koppelingsregister: direction read', () => {
  test('koppelingsregister/AC-16: GET and HEAD without onlyReads each make one call', async () => {
    const reading = await readingOn();

    expect(await client.call(reading, request)).toStrictEqual(OK_RESULT);
    await client.call(reading, { ...request, method: 'HEAD', schema: z.undefined() });

    expect(partner.calls('GET /items/i-1')).toBe(1);
    expect(partner.calls('HEAD /items/i-1')).toBe(1);
    expect(partner.requests).toHaveLength(2);
  });

  test('koppelingsregister/AC-17: POST with onlyReads true makes one call with its body; the outbound request has no key onlyReads', async () => {
    const reading = await readingOn();

    expect(await client.call(reading, { ...post, onlyReads: true })).toStrictEqual(OK_RESULT);

    expect(partner.calls('POST /items/i-1')).toBe(1);
    expect(partner.requests.map((sent) => sent.body)).toStrictEqual(['{"term":"abc"}']);
    expect(outboundSpy.requests).toHaveLength(1);
    expect(Object.keys(outboundSpy.requests[0] ?? {})).toContain('body');
    expect(Object.keys(outboundSpy.requests[0] ?? {})).not.toContain('onlyReads');
  });

  test('koppelingsregister/AC-18: POST without onlyReads gives OutboundUsageError that names direction', async () => {
    const reading = await readingOn();

    expectDirectionError(await failure(client.call(reading, post)));
  });

  test.each(['true', 1])(
    'koppelingsregister/AC-18: POST with onlyReads %j (not true) gives OutboundUsageError that names direction',
    async (value) => {
      const reading = await readingOn();
      const onlyReads = unsafeCast<true>(value, 'test: a value other than true for onlyReads');

      expectDirectionError(await failure(client.call(reading, { ...post, onlyReads })));
    },
  );

  test.each(['PUT', 'PATCH', 'DELETE'] as const)(
    'koppelingsregister/AC-19: %s without onlyReads gives the direction error',
    async (method) => {
      const reading = await readingOn();

      expectDirectionError(await failure(client.call(reading, { ...request, method })));
    },
  );

  test.each(['PUT', 'PATCH', 'DELETE'] as const)(
    'koppelingsregister/AC-19: %s with onlyReads true gives the direction error',
    async (method) => {
      const reading = await readingOn();

      expectDirectionError(await failure(client.call(reading, { ...request, method, onlyReads: true })));
    },
  );

  test('koppelingsregister/AC-20: POST with onlyReads true, no idempotencyKey and a 503 gives UPSTREAM_UNAVAILABLE after one call', async () => {
    const reading = await readingOn();
    const search = { requestId: 'r-1', method: 'POST', path: '/search', schema: item, onlyReads: true } as const;

    const error = await failure(client.call(reading, search));

    expect(error).toMatchObject({ code: 'UPSTREAM_UNAVAILABLE' });
    expect(partner.calls('POST /search')).toBe(1);
  });

  test('koppelingsregister/AC-21: under the marker, POST without onlyReads gives OutboundForbiddenError', async () => {
    const reading = await readingOn();

    const error = await failure(guarded(actor, async () => client.call(reading, post), { requestId: 'r-in' }));

    expect(error).toBeInstanceOf(OutboundForbiddenError);
    expect(partner.requests).toHaveLength(0);
  });

  test('koppelingsregister/AC-22: with a reading that is not valid, POST without onlyReads gives the message of the reading check', async () => {
    db.states.set('other', true);
    const reading = await readingOf('other');
    const viaGet = await failure(client.call(reading, request));
    expect(viaGet).toBeInstanceOf(OutboundUsageError);

    const error = await failure(client.call(reading, post));

    expect(error).toBeInstanceOf(OutboundUsageError);
    expect(error).toHaveProperty('message', viaGet instanceof Error ? viaGet.message : '');
    expect(error).toHaveProperty('message', expect.not.stringContaining('direction'));
    expect(partner.requests).toHaveLength(0);
  });

  test('koppelingsregister/AC-23: with the state off, POST without onlyReads gives the direction error and no line DISABLED', async () => {
    const reading = await readingOf('partner');
    expect(reading.enabled).toBe(false);

    expectDirectionError(await failure(client.call(reading, post)));
  });

  test('koppelingsregister/AC-24: with the state off, POST with onlyReads true gives UPSTREAM_UNAVAILABLE and one line DISABLED', async () => {
    const reading = await readingOf('partner');
    expect(reading.enabled).toBe(false);

    const error = await failure(client.call(reading, { ...post, onlyReads: true }));

    expect(error).toMatchObject({ code: 'UPSTREAM_UNAVAILABLE' });
    expect(partner.requests).toHaveLength(0);
    expect(lines.map((line) => [line.outcome, line.method])).toStrictEqual([['DISABLED', 'POST']]);
  });

  test('koppelingsregister/AC-25: with direction read and write, POST and DELETE without onlyReads each make one call', async () => {
    const writer = createIntegrationClient(
      { name: 'partner', hosts: ['127.0.0.1'], traits: { ...TRAITS, direction: ['read', 'write'] } },
      { baseUrl: partner.url, appEnv: 'test', log: () => undefined },
    );
    const reading = await readingOn();

    expect(await writer.call(reading, post)).toStrictEqual(OK_RESULT);
    expect(await writer.call(reading, { ...request, method: 'DELETE' })).toStrictEqual(OK_RESULT);

    expect(partner.calls('POST /items/i-1')).toBe(1);
    expect(partner.calls('DELETE /items/i-1')).toBe(1);
    expect(partner.requests).toHaveLength(2);
  });
});

// AC-26 and AC-27 are proven by `pnpm typecheck`: these functions are never called. Until the build each directive
// for AC-26 is reported as unused (the expected red).

interface Caller {
  readonly client: IntegrationClient;
  readonly reading: SwitchReading;
}

function pathOfTypeString({ client: caller, reading }: Caller, path: string) {
  return caller.call(reading, {
    requestId: 'r-1',
    method: 'GET',
    // @ts-expect-error -- koppelingsregister/AC-26: a path of type string does not compile
    path,
    schema: item,
  });
}

function pathWithOpenString({ client: caller, reading }: Caller, path: `/items/${string}`) {
  return caller.call(reading, {
    requestId: 'r-1',
    method: 'GET',
    // @ts-expect-error -- koppelingsregister/AC-26: a template literal type with an open string part does not compile
    path,
    schema: item,
  });
}

function pathWithOpenNumber({ client: caller, reading }: Caller, path: `/items/${number}`) {
  return caller.call(reading, {
    requestId: 'r-1',
    method: 'GET',
    // @ts-expect-error -- koppelingsregister/AC-26: a template literal type with an open number part does not compile
    path,
    schema: item,
  });
}

function pathLiteralOrOpen({ client: caller, reading }: Caller, path: '/search' | `/items/${string}`) {
  return caller.call(reading, {
    requestId: 'r-1',
    method: 'GET',
    // @ts-expect-error -- koppelingsregister/AC-26: a union of a literal with an open type does not compile
    path,
    schema: item,
  });
}

function pathLiteral({ client: caller, reading }: Caller) {
  return caller.call(reading, { requestId: 'r-1', method: 'GET', path: '/items', schema: item });
}

function pathUnionOfLiterals({ client: caller, reading }: Caller, path: '/items' | '/search') {
  return caller.call(reading, { requestId: 'r-1', method: 'GET', path, schema: item });
}

function pathCastToLiteral({ client: caller, reading }: Caller, built: string) {
  const path = unsafeCast<'/items/:id'>(built, 'test: the visible way out for a built path');
  return caller.call(reading, { requestId: 'r-1', method: 'GET', path, schema: item });
}

describe('koppelingsregister: the type of path (proof: pnpm typecheck)', () => {
  test('koppelingsregister/AC-26: a path of type string or with an open part does not compile', () => {
    const refused = [pathOfTypeString, pathWithOpenString, pathWithOpenNumber, pathLiteralOrOpen];

    expect(refused).toHaveLength(4);
  });

  test('koppelingsregister/AC-27: a literal, a union of literals and an unsafeCast to a literal compile', () => {
    const accepted = [pathLiteral, pathUnionOfLiterals, pathCastToLiteral];

    expect(accepted).toHaveLength(3);
  });
});
