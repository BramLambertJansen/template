import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { AppError } from '../errors.ts';
import { createOutboundClient } from './create.ts';
import { OutboundUsageError, type OutboundConfig } from './index.ts';
import { startFakePartner, type FakePartner, type FakeRoutes } from './testing.ts';

// Spec uitgaande-client, unit part: the ACs without real waiting, the spies on `cancel` of the body, the Retry-After
// parser and the jitter (small values). Network only against the local fake partner (R-EXC-07); fetch is real.

const partners: FakePartner[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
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

// The error of a rejected call; an UPSTREAM_* is an AppError without cause.
async function upstreamCode(promise: Promise<unknown>): Promise<string> {
  const error = await promise.then(
    () => null,
    (reason: unknown) => reason,
  );
  if (!(error instanceof AppError)) throw new Error(`expected an AppError, got ${String(error)}`);
  expect(error.cause).toBeUndefined();
  return error.code;
}

const cancelSpy = () => vi.spyOn(ReadableStream.prototype, 'cancel');

describe('uitgaande-client/AC-3: POST without a key is not retried', () => {
  test('uitgaande-client/AC-3: a 503 gives UPSTREAM_UNAVAILABLE after 1 call', async () => {
    const partner = await partnerWith({ 'POST /orders': [{ status: 503 }, { status: 201, json: { id: 'o-1' } }] });
    const client = createOutboundClient(configFor(partner));

    const code = await upstreamCode(
      client.call({ requestId: 'r-1', method: 'POST', path: '/orders', body: { a: 1 }, schema: item }),
    );

    expect(code).toBe('UPSTREAM_UNAVAILABLE');
    expect(partner.calls('POST /orders')).toBe(1);
  });

  test('uitgaande-client/AC-3: a broken connection gives UPSTREAM_UNAVAILABLE after 1 call', async () => {
    const partner = await partnerWith({ 'POST /orders': [{ destroy: true }, { status: 201, json: { id: 'o-1' } }] });
    const client = createOutboundClient(configFor(partner));

    const code = await upstreamCode(
      client.call({ requestId: 'r-1', method: 'POST', path: '/orders', body: { a: 1 }, schema: item }),
    );

    expect(code).toBe('UPSTREAM_UNAVAILABLE');
    expect(partner.calls('POST /orders')).toBe(1);
  });
});

describe('uitgaande-client/AC-4: POST with a key is retried with the same Idempotency-Key', () => {
  test('uitgaande-client/AC-4: first 503, then 201: succeeds after 2 calls with the same key', async () => {
    const partner = await partnerWith({ 'POST /orders': [{ status: 503 }, { status: 201, json: { id: 'o-1' } }] });
    const client = createOutboundClient(configFor(partner));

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

describe('uitgaande-client/AC-6: Retry-After that does not fit in the budget', () => {
  test('uitgaande-client/AC-6: 429 with Retry-After 30 gives UPSTREAM_UNAVAILABLE within 500 ms after 1 call, body cancelled', async () => {
    const partner = await partnerWith({
      'GET /items': { status: 429, headers: { 'retry-after': '30' }, json: { fout: 'too fast' } },
    });
    const client = createOutboundClient(configFor(partner, { budgetMs: 8000 }));
    const cancel = cancelSpy();
    const started = performance.now();

    const code = await upstreamCode(client.call({ requestId: 'r-1', method: 'GET', path: '/items', schema: item }));

    expect(code).toBe('UPSTREAM_UNAVAILABLE');
    expect(performance.now() - started).toBeLessThan(500);
    expect(partner.calls('GET /items')).toBe(1);
    expect(cancel).toHaveBeenCalledTimes(1);
  });
});

describe('uitgaande-client/AC-7: which GET outcomes are retried', () => {
  test.each([
    [400, 'UPSTREAM_INVALID'],
    [404, 'UPSTREAM_INVALID'],
    [500, 'UPSTREAM_UNAVAILABLE'],
  ])('uitgaande-client/AC-7: a GET with %i gives %s after 1 call', async (status, expected) => {
    const partner = await partnerWith({ 'GET /items': { status, json: { fout: 'x' } } });
    const client = createOutboundClient(configFor(partner));

    const code = await upstreamCode(client.call({ requestId: 'r-1', method: 'GET', path: '/items', schema: item }));

    expect(code).toBe(expected);
    expect(partner.calls('GET /items')).toBe(1);
  });

  test('uitgaande-client/AC-7: always 503 with maxAttempts 3 gives 3 calls and every unread body cancelled', async () => {
    const partner = await partnerWith({ 'GET /items': { status: 503, json: { fout: 'gone' } } });
    const client = createOutboundClient(configFor(partner, { maxAttempts: 3 }));
    const cancel = cancelSpy();

    const code = await upstreamCode(client.call({ requestId: 'r-1', method: 'GET', path: '/items', schema: item }));

    expect(code).toBe('UPSTREAM_UNAVAILABLE');
    expect(partner.calls('GET /items')).toBe(3);
    expect(cancel).toHaveBeenCalledTimes(3);
  });

  test('uitgaande-client/AC-7: first a broken connection, then 200: succeeds after 2 calls', async () => {
    const partner = await partnerWith({ 'GET /items': [{ destroy: true }, { status: 200, json: { id: 'i-1' } }] });
    const client = createOutboundClient(configFor(partner));

    const result = await client.call({ requestId: 'r-1', method: 'GET', path: '/items', schema: item });

    expect(result).toStrictEqual({ ok: true, status: 200, data: { id: 'i-1' } });
    expect(partner.calls('GET /items')).toBe(2);
  });
});

describe('uitgaande-client/AC-9: redirects are never followed', () => {
  test('uitgaande-client/AC-9: a 302 to a second fake partner gives UPSTREAM_INVALID; the second counts 0', async () => {
    const second = await partnerWith({ 'GET /items': { status: 200, json: { id: 'elsewhere' } } });
    const first = await partnerWith({ 'GET /items': { status: 302, headers: { location: `${second.url}/items` } } });
    const client = createOutboundClient(configFor(first));

    const code = await upstreamCode(client.call({ requestId: 'r-1', method: 'GET', path: '/items', schema: item }));

    expect(code).toBe('UPSTREAM_INVALID');
    expect(first.calls('GET /items')).toBe(1);
    expect(second.calls('GET /items')).toBe(0);
  });
});

describe('uitgaande-client/AC-11: the response must match the schema', () => {
  test.each([
    ['a 200 that does not match the schema', { status: 200, json: { geheim: 'partner-secret' } }],
    ['a 200 that is not JSON', { status: 200, body: 'partner-secret, no json' }],
  ])('uitgaande-client/AC-11: %s gives UPSTREAM_INVALID without partner text', async (_label, answer) => {
    const partner = await partnerWith({ 'GET /items': answer });
    const client = createOutboundClient(configFor(partner));

    const error = await client.call({ requestId: 'r-1', method: 'GET', path: '/items', schema: item }).then(
      () => null,
      (reason: unknown) => reason,
    );

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'UPSTREAM_INVALID', cause: undefined });
    expect(JSON.stringify(error, Object.getOwnPropertyNames(error))).not.toContain('partner-secret');
  });

  test.each([
    ['a 204', { status: 204 }, 204],
    ['an empty 200', { status: 200, body: '' }, 200],
  ])('uitgaande-client/AC-11: %s gives the schema undefined', async (_label, answer, status) => {
    const partner = await partnerWith({ 'GET /items': answer });
    const client = createOutboundClient(configFor(partner));
    const seen: unknown[] = [];
    const schema = z.custom<undefined>((value) => {
      seen.push(value);
      return value === undefined;
    });

    const result = await client.call({ requestId: 'r-1', method: 'GET', path: '/items', schema });

    expect(result).toStrictEqual({ ok: true, status, data: undefined });
    expect(seen).toStrictEqual([undefined]);
  });
});

describe('uitgaande-client/AC-12: expected status via expect', () => {
  test('uitgaande-client/AC-12: a 404 without expect gives UPSTREAM_INVALID', async () => {
    const partner = await partnerWith({ 'GET /items': { status: 404, json: { fout: 'gone' } } });
    const client = createOutboundClient(configFor(partner));

    const code = await upstreamCode(client.call({ requestId: 'r-1', method: 'GET', path: '/items', schema: item }));

    expect(code).toBe('UPSTREAM_INVALID');
  });

  test('uitgaande-client/AC-12: with expect [404] { ok: false, status: 404 } and the body cancelled', async () => {
    const partner = await partnerWith({ 'GET /items': { status: 404, json: { fout: 'gone' } } });
    const client = createOutboundClient(configFor(partner));
    const cancel = cancelSpy();

    const result = await client.call({ requestId: 'r-1', method: 'GET', path: '/items', schema: item, expect: [404] });

    expect(result).toStrictEqual({ ok: false, status: 404 });
    expect(partner.calls('GET /items')).toBe(1);
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  test.each([[429], [500]])(
    'uitgaande-client/AC-12: expect [%i] gives an OutboundUsageError without a call',
    async (status) => {
      const partner = await partnerWith({ 'GET /items': { status, json: {} } });
      const client = createOutboundClient(configFor(partner));
      const attempt = async () =>
        client.call({ requestId: 'r-1', method: 'GET', path: '/items', schema: item, expect: [status] });

      await expect(attempt()).rejects.toBeInstanceOf(OutboundUsageError);
      expect(partner.requests).toHaveLength(0);
    },
  );
});

describe('uitgaande-client/AC-13: response above maxResponseBytes', () => {
  const big = JSON.stringify({ id: 'x'.repeat(2000) });

  test.each([
    ['with Content-Length', { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(big)) }],
    ['without Content-Length', { 'content-type': 'application/json', 'transfer-encoding': 'chunked' }],
  ])('uitgaande-client/AC-13: %s gives UPSTREAM_INVALID', async (_label, headers) => {
    const partner = await partnerWith({ 'GET /items': { status: 200, headers, body: big } });
    const client = createOutboundClient(configFor(partner, { maxResponseBytes: 100 }));

    const code = await upstreamCode(
      client.call({ requestId: 'r-1', method: 'GET', path: '/items', schema: z.object({ id: z.string() }) }),
    );

    expect(code).toBe('UPSTREAM_INVALID');
  });

  test('uitgaande-client/AC-13: a gzip body below the limit that ends up above it when decoded gives UPSTREAM_INVALID', async () => {
    const decoded = JSON.stringify({ id: 'x'.repeat(5000) });
    const compressed = gzipSync(Buffer.from(decoded));
    const partner = await partnerWith({
      'GET /items': {
        status: 200,
        headers: {
          'content-type': 'application/json',
          'content-encoding': 'gzip',
          'content-length': String(compressed.byteLength),
        },
        body: compressed,
      },
    });
    const client = createOutboundClient(configFor(partner, { maxResponseBytes: 1000 }));

    const code = await upstreamCode(
      client.call({ requestId: 'r-1', method: 'GET', path: '/items', schema: z.object({ id: z.string() }) }),
    );

    expect(compressed.byteLength).toBeLessThan(1000);
    expect(code).toBe('UPSTREAM_INVALID');
  });

  test('uitgaande-client/AC-13: a HEAD with Content-Length 5000000 and no body gives the schema undefined', async () => {
    const partner = await partnerWith({
      'HEAD /items': { status: 200, headers: { 'content-type': 'application/json', 'content-length': '5000000' } },
    });
    const client = createOutboundClient(configFor(partner));
    const seen: unknown[] = [];
    const schema = z.custom<undefined>((value) => {
      seen.push(value);
      return value === undefined;
    });

    const result = await client.call({ requestId: 'r-1', method: 'HEAD', path: '/items', schema });

    expect(result).toStrictEqual({ ok: true, status: 200, data: undefined });
    expect(seen).toStrictEqual([undefined]);
    expect(partner.calls('HEAD /items')).toBe(1);
  });
});

describe('Retry-After parser and backoff (spec uitgaande-client, Retrying; edge cases)', () => {
  test.each([
    ['Retry-After 0', '0'],
    ['an HTTP date in the past', new Date(Date.now() - 60_000).toUTCString()],
  ])('%s: wait time 0, the second attempt follows immediately', async (_label, retryAfter) => {
    const partner = await partnerWith({
      'GET /items': [
        { status: 429, headers: { 'retry-after': retryAfter } },
        { status: 200, json: { id: 'i-1' } },
      ],
    });
    const client = createOutboundClient(configFor(partner));
    const started = performance.now();

    const result = await client.call({ requestId: 'r-1', method: 'GET', path: '/items', schema: item });

    expect(result).toStrictEqual({ ok: true, status: 200, data: { id: 'i-1' } });
    expect(partner.calls('GET /items')).toBe(2);
    expect(performance.now() - started).toBeLessThan(500);
  });

  test('jitter: three attempts on 503 wait at most 200 + 400 ms together (backoff 200 × 2^(n−1))', async () => {
    const partner = await partnerWith({ 'GET /items': { status: 503 } });
    const client = createOutboundClient(configFor(partner, { maxAttempts: 3 }));
    const started = performance.now();

    const code = await upstreamCode(client.call({ requestId: 'r-1', method: 'GET', path: '/items', schema: item }));

    expect(code).toBe('UPSTREAM_UNAVAILABLE');
    expect(partner.calls('GET /items')).toBe(3);
    expect(performance.now() - started).toBeLessThan(1200);
  });

  test('edge case: a 504 from the partner itself is UPSTREAM_UNAVAILABLE, not an own time-out', async () => {
    const partner = await partnerWith({ 'GET /items': { status: 504 } });
    const client = createOutboundClient(configFor(partner, { maxAttempts: 1 }));

    const code = await upstreamCode(client.call({ requestId: 'r-1', method: 'GET', path: '/items', schema: item }));

    expect(code).toBe('UPSTREAM_UNAVAILABLE');
  });
});
