import { afterEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { createOutboundClient } from './create.ts';
import { OutboundUsageError, type OutboundRequest } from './index.ts';
import { startFakePartner, type FakePartner } from './testing.ts';

// Spec uitgaande-client AC-10: the URL is built from template and parameters; a wrong call does not go onto the network
// and the message never names a parameter value. Network only against the local fake partner (R-EXC-07).

const partners: FakePartner[] = [];
afterEach(async () => {
  await Promise.all(partners.splice(0).map(async (partner) => partner.close()));
});

async function clientFor(routes: Parameters<typeof startFakePartner>[0]) {
  const partner = await startFakePartner(routes);
  partners.push(partner);
  const client = createOutboundClient({
    name: 'partner',
    baseUrl: `${partner.url}/api`,
    hosts: ['127.0.0.1'],
    appEnv: 'test',
    log: () => undefined,
  });
  return { partner, client };
}

const item = z.object({ id: z.string() }).strict();
type Request = OutboundRequest<typeof item, never>;
const base: Request = { requestId: 'r-1', method: 'GET', path: '/items/:id', params: { id: 'i-1' }, schema: item };
const withoutParams: Request = { requestId: 'r-1', method: 'GET', path: '/items/:id', schema: item };

describe('uitgaande-client/AC-10: parameters are encoded', () => {
  test('uitgaande-client/AC-10: parameter a/b?c arrives as /items/a%2Fb%3Fc', async () => {
    const { partner, client } = await clientFor({ 'GET /api/items/a%2Fb%3Fc': { status: 200, json: { id: 'ok' } } });

    const result = await client.call({ ...base, params: { id: 'a/b?c' } });

    expect(result).toStrictEqual({ ok: true, status: 200, data: { id: 'ok' } });
    expect(partner.requests.map((request) => request.path)).toStrictEqual(['/api/items/a%2Fb%3Fc']);
  });

  test('uitgaande-client/AC-10: query goes via URLSearchParams', async () => {
    const { partner, client } = await clientFor({ 'GET /api/items/i-1': { status: 200, json: { id: 'ok' } } });

    await client.call({ ...base, query: { q: 'a&b=c', n: 2, vlag: true } });

    expect(partner.requests.map((request) => request.path)).toStrictEqual(['/api/items/i-1?q=a%26b%3Dc&n=2&vlag=true']);
  });
});

describe('uitgaande-client/AC-10: a wrong call gives an OutboundUsageError without a call', () => {
  const secret = 'p-value-secret';

  test('uitgaande-client/AC-10: no params for a :name in the template', async () => {
    const { partner, client } = await clientFor({});
    const attempt = async () => client.call(withoutParams);

    await expect(attempt()).rejects.toBeInstanceOf(OutboundUsageError);
    expect(partner.requests).toHaveLength(0);
  });

  test.each<[string, Partial<Request>]>([
    ['parameter ..', { params: { id: '..' } }],
    ['parameter .', { params: { id: '.' } }],
    ['empty parameter', { params: { id: '' } }],
    ['template with ?', { path: '/items/:id?x=1' }],
    ['template with #', { path: '/items/:id#x' }],
    ['template with //', { path: '//items/:id' }],
    ['template with .. segment', { path: '/items/../:id' }],
    ['template without leading /', { path: 'items/:id' }],
    ['a full URL as template', { path: 'https://evil.example/items/:id' }],
    ['a missing parameter', { params: {} }],
    ['an extra parameter', { params: { id: 'i-1', extra: secret } }],
    ['a body with GET', { body: { x: 1 } }],
    ['a body with HEAD', { method: 'HEAD', body: { x: 1 } }],
    ['a body with DELETE', { method: 'DELETE', body: { x: 1 } }],
    ['a key with a space', { idempotencyKey: `key ${secret}` }],
    ['an empty key', { idempotencyKey: '' }],
    ['a key that is too long', { idempotencyKey: 'k'.repeat(201) }],
  ])('uitgaande-client/AC-10: %s', async (_label, change) => {
    const { partner, client } = await clientFor({});
    const attempt = async () => client.call({ ...base, ...change });

    await expect(attempt()).rejects.toBeInstanceOf(OutboundUsageError);
    expect(partner.requests).toHaveLength(0);
  });

  test.each<[string, Partial<Request>]>([
    ['an extra parameter', { params: { id: 'i-1', extra: secret } }],
    ['a missing parameter next to another value', { path: '/items/:id/:sub', params: { id: secret } }],
    ['a key with a space', { idempotencyKey: `key ${secret}` }],
    ['a parameter .. next to a secret query', { params: { id: '..' }, query: { token: secret } }],
  ])('uitgaande-client/AC-10: the message for %s does not name the value', async (_label, change) => {
    const { partner, client } = await clientFor({});

    const attempt = async () => client.call({ ...base, ...change });
    const error = await attempt().then(
      () => null,
      (reason: unknown) => reason,
    );

    expect(error).toBeInstanceOf(OutboundUsageError);
    expect(String(error)).not.toContain('secret');
    expect(partner.requests).toHaveLength(0);
  });
});
