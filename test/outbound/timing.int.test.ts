import { afterEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { AppError } from '../../src/core/api/errors.ts';
import { createOutboundClient } from '../../src/core/api/outbound/create.ts';
import type { OutboundConfig } from '../../src/core/api/outbound/index.ts';
import { startFakePartner, type FakePartner, type FakeRoutes } from '../../src/core/api/outbound/testing.ts';

// Spec uitgaande-client, the ACs with real wait times (AC-1, AC-2, the timeout part of AC-4, AC-5). Real fetch against the
// local fake partner (R-EXC-07); timing assertions with the margins from the spec.

const partners: FakePartner[] = [];
afterEach(async () => {
  await Promise.all(partners.splice(0).map(async (partner) => partner.close()));
});

async function partnerWith(routes: FakeRoutes): Promise<FakePartner> {
  const partner = await startFakePartner(routes);
  partners.push(partner);
  return partner;
}

const configFor = (partner: FakePartner, extra: Partial<OutboundConfig> = {}): OutboundConfig => ({
  name: 'partner',
  baseUrl: partner.url,
  hosts: ['127.0.0.1'],
  appEnv: 'test',
  log: () => undefined,
  ...extra,
});

const item = z.object({ id: z.string() }).strict();
const getItems = { requestId: 'r-1', method: 'GET', path: '/items', schema: item } as const;

async function upstreamCode(promise: Promise<unknown>): Promise<string> {
  const error = await promise.then(
    () => null,
    (reason: unknown) => reason,
  );
  if (!(error instanceof AppError)) throw new Error(`expected an AppError, got ${String(error)}`);
  expect(error.cause).toBeUndefined();
  return error.code;
}

describe('uitgaande-client/AC-1: timeout per attempt', () => {
  test('uitgaande-client/AC-1: GET with timeoutMs 300, maxAttempts 1 and 2 s delay gives UPSTREAM_TIMEOUT within 300–1000 ms after 1 call', async () => {
    const partner = await partnerWith({ 'GET /items': { status: 200, json: { id: 'late' }, delayMs: 2000 } });
    const client = createOutboundClient(configFor(partner, { timeoutMs: 300, maxAttempts: 1 }));
    const started = performance.now();

    const code = await upstreamCode(client.call(getItems));
    const elapsed = performance.now() - started;

    expect(code).toBe('UPSTREAM_TIMEOUT');
    expect(elapsed).toBeGreaterThanOrEqual(300);
    expect(elapsed).toBeLessThan(1000);
    expect(partner.calls('GET /items')).toBe(1);
  });
});

describe('the timeout applies to the body too (spec uitgaande-client, Retry)', () => {
  test('a body that hangs: bodyDelayMs 2000 with timeoutMs 300 and maxAttempts 1 gives UPSTREAM_TIMEOUT within 1000 ms', async () => {
    const partner = await partnerWith({
      'GET /items': { status: 200, json: { id: 'slow' }, bodyDelayMs: 2000 },
    });
    const client = createOutboundClient(configFor(partner, { timeoutMs: 300, maxAttempts: 1 }));
    const started = performance.now();

    const code = await upstreamCode(client.call(getItems));

    expect(code).toBe('UPSTREAM_TIMEOUT');
    expect(performance.now() - started).toBeLessThan(1000);
    expect(partner.calls('GET /items')).toBe(1);
  });
});

describe('uitgaande-client/AC-2: the budget bounds the attempts', () => {
  test('uitgaande-client/AC-2: every 503 after 900 ms with budget 1500 gives at most 2 calls, within 1800 ms, UPSTREAM_TIMEOUT', async () => {
    const partner = await partnerWith({ 'GET /items': { status: 503, delayMs: 900 } });
    const client = createOutboundClient(configFor(partner, { timeoutMs: 1000, budgetMs: 1500, maxAttempts: 3 }));
    const started = performance.now();

    const code = await upstreamCode(client.call(getItems));

    expect(code).toBe('UPSTREAM_TIMEOUT');
    expect(performance.now() - started).toBeLessThan(1800);
    expect(partner.calls('GET /items')).toBeLessThanOrEqual(2);
  });
});

describe('uitgaande-client/AC-4: POST with a key after a timeout', () => {
  test('uitgaande-client/AC-4: first a timeout, then 201: succeeds after 2 calls with the same Idempotency-Key', async () => {
    const partner = await partnerWith({
      'POST /orders': [
        { status: 201, json: { id: 'too-late' }, delayMs: 1500 },
        { status: 201, json: { id: 'o-1' } },
      ],
    });
    const client = createOutboundClient(configFor(partner, { timeoutMs: 300 }));

    const result = await client.call({
      requestId: 'r-1',
      method: 'POST',
      path: '/orders',
      body: { a: 1 },
      schema: item,
      idempotencyKey: 'order-123',
    });

    expect(result).toStrictEqual({ ok: true, status: 201, data: { id: 'o-1' } });
    expect(partner.calls('POST /orders')).toBe(2);
    expect(partner.requests.map((request) => request.headers['idempotency-key'])).toStrictEqual([
      'order-123',
      'order-123',
    ]);
  });
});

describe('uitgaande-client/AC-5: Retry-After', () => {
  async function gapAfter(retryAfter: string): Promise<number> {
    const partner = await partnerWith({
      'GET /items': [
        { status: 429, headers: { 'retry-after': retryAfter } },
        { status: 200, json: { id: 'i-1' } },
      ],
    });
    const client = createOutboundClient(configFor(partner));

    const result = await client.call(getItems);

    expect(result).toStrictEqual({ ok: true, status: 200, data: { id: 'i-1' } });
    expect(partner.calls('GET /items')).toBe(2);
    // Arrival times as the fake partner records them (`at`, performance.now()). Arrival 1 lies before the first response
    // and arrival 2 after the start of the second call: the measured gap is the wait time plus the response time of
    // attempt 1 (locally a few ms, the first response has no delay). So it can never be smaller than the wait time; the
    // limit of 1000 ms from the spec applies without a margin.
    const [first, second] = partner.requests;
    if (first === undefined || second === undefined) throw new Error('two requests expected');
    return second.at - first.at;
  }

  test('uitgaande-client/AC-5: 429 with Retry-After 1, then 200: the second call starts at least 1000 ms later', async () => {
    expect(await gapAfter('1')).toBeGreaterThanOrEqual(1000);
  });

  test('uitgaande-client/AC-5: 429 with an HTTP date 2 s ahead: at least 1000 ms', async () => {
    expect(await gapAfter(new Date(Date.now() + 2000).toUTCString())).toBeGreaterThanOrEqual(1000);
  });

  test('uitgaande-client/AC-5: 429 with Retry-After soon: the backoff applies (at most 200 ms for the first retry)', async () => {
    expect(await gapAfter('soon')).toBeLessThan(1000);
  });
});
