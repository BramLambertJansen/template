import { afterEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { createOutboundClient } from './create.ts';
import type { OutboundConfig, OutboundLogEntry } from './index.ts';
import { startFakePartner, type FakePartner, type FakeRoutes } from './testing.ts';

// Spec uitgaande-client AC-14: one log line per attempt with exactly the spec's fields, never headers, body, query or
// secrets; a throwing log writer does not stop the call. Network only against the local fake partner (R-EXC-07).

const partners: FakePartner[] = [];
afterEach(async () => {
  await Promise.all(partners.splice(0).map(async (partner) => partner.close()));
});

async function partnerWith(routes: FakeRoutes): Promise<FakePartner> {
  const partner = await startFakePartner(routes);
  partners.push(partner);
  return partner;
}

const configFor = (partner: FakePartner, log: OutboundConfig['log']): OutboundConfig => ({
  name: 'payment-partner',
  baseUrl: partner.url,
  hosts: ['127.0.0.1'],
  appEnv: 'test',
  headers: { Authorization: 'Bearer h-secret' },
  ...(log === undefined ? {} : { log }),
});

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
const item = z.object({ id: z.string() }).strict();
const secretCall = {
  requestId: 'r-log',
  method: 'POST',
  path: '/items/:id',
  params: { id: 'p-secret' },
  query: { token: 'q-secret' },
  body: { waarde: 'b-secret' },
  schema: item,
  idempotencyKey: 'key-1',
} as const;

describe('uitgaande-client/AC-14: the log never names secrets', () => {
  test('uitgaande-client/AC-14: every log line has exactly the fields from the spec, path /items/:id and no secret anywhere', async () => {
    const partner = await partnerWith({
      'POST /items/p-secret': [{ status: 503 }, { status: 200, json: { id: 'i-1' } }],
    });
    const entries: OutboundLogEntry[] = [];
    const client = createOutboundClient(configFor(partner, (entry) => entries.push(entry)));

    const result = await client.call(secretCall);

    expect(result).toStrictEqual({ ok: true, status: 200, data: { id: 'i-1' } });
    // The partner did receive the secrets: the log leaves them out, not the request.
    expect(partner.requests[0]).toMatchObject({
      path: '/items/p-secret?token=q-secret',
      headers: { authorization: 'Bearer h-secret' },
      body: JSON.stringify({ waarde: 'b-secret' }),
    });
    expect(entries).toHaveLength(2);
    for (const entry of entries) expect(Object.keys(entry).toSorted()).toStrictEqual(FIELDS);
    expect(JSON.stringify(entries)).not.toContain('secret');
    expect(entries).toMatchObject([
      {
        requestId: 'r-log',
        outbound: 'payment-partner',
        method: 'POST',
        path: '/items/:id',
        status: 503,
        attempt: 1,
        outcome: 'UPSTREAM_UNAVAILABLE',
        retry: true,
      },
      {
        requestId: 'r-log',
        outbound: 'payment-partner',
        method: 'POST',
        path: '/items/:id',
        status: 200,
        attempt: 2,
        outcome: 'OK',
        retry: false,
      },
    ]);
    for (const entry of entries) {
      expect(Number.isNaN(Date.parse(entry.time))).toBe(false);
      expect(entry.durationMs).toBeGreaterThanOrEqual(0);
    }
  });

  test('uitgaande-client/AC-14: without a response status is null', async () => {
    const partner = await partnerWith({ 'GET /items/p-secret': { destroy: true } });
    const entries: OutboundLogEntry[] = [];
    const client = createOutboundClient({
      ...configFor(partner, (entry) => entries.push(entry)),
      maxAttempts: 1,
    });

    await client
      .call({ requestId: 'r-log', method: 'GET', path: '/items/:id', params: { id: 'p-secret' }, schema: item })
      .catch(() => undefined);

    expect(entries).toMatchObject([{ status: null, attempt: 1, outcome: 'UPSTREAM_UNAVAILABLE', retry: false }]);
    expect(JSON.stringify(entries)).not.toContain('secret');
  });

  test('uitgaande-client/AC-14: a throwing log writer lets the call succeed', async () => {
    const partner = await partnerWith({ 'POST /items/p-secret': { status: 200, json: { id: 'i-1' } } });
    let written = 0;
    const client = createOutboundClient(
      configFor(partner, () => {
        written += 1;
        throw new Error('log writer broken');
      }),
    );

    const result = await client.call(secretCall);

    expect(result).toStrictEqual({ ok: true, status: 200, data: { id: 'i-1' } });
    expect(written).toBe(1);
  });
});
