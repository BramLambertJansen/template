import { describe, expect, test } from 'vitest';
import { stripTokens } from './strip-token.ts';

// No `token` in a JSON response of /api/auth/* (ADR 0075, spec inloggat-dichten/AC-9). The real endpoints:
// test/auth/eenmalig.int.test.ts (AC-8).
function json(body: unknown, headers: Record<string, string> = {}): Response {
  const text = JSON.stringify(body);
  const response = new Response(text, {
    status: 200,
    headers: { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(text)), ...headers },
  });
  response.headers.append('set-cookie', '__Host-auth.session_token=abc; Path=/; Secure; HttpOnly');
  response.headers.append('set-cookie', '__Host-auth.session_data=def; Path=/; Secure; HttpOnly');
  return response;
}

describe('stripTokens', () => {
  test('token gone at the top level, in a nested object and in an array; the rest stays', async () => {
    const response = await stripTokens(
      json({
        token: 't1',
        user: { id: 'u', token: 't2' },
        session: { token: 't3', id: 's' },
        list: [{ token: 't4', a: 1 }],
      }),
    );

    expect(await response.json()).toStrictEqual({ user: { id: 'u' }, session: { id: 's' }, list: [{ a: 1 }] });
  });

  test('status, Set-Cookie and content-type stay equal; Content-Length matches the new body', async () => {
    const response = await stripTokens(json({ token: 't', user: { id: 'u' } }));
    const text = await response.clone().text();

    expect(response.status).toBe(200);
    expect(response.headers.getSetCookie()).toStrictEqual([
      '__Host-auth.session_token=abc; Path=/; Secure; HttpOnly',
      '__Host-auth.session_data=def; Path=/; Secure; HttpOnly',
    ]);
    expect(response.headers.get('content-type')).toBe('application/json');
    expect(response.headers.get('content-length')).toBe(String(Buffer.byteLength(text)));
  });

  test('also with an error status and with application/problem+json', async () => {
    const response = await stripTokens(
      new Response(JSON.stringify({ token: 't', code: 'X' }), {
        status: 401,
        headers: { 'content-type': 'application/problem+json; charset=utf-8' },
      }),
    );

    expect(response.status).toBe(401);
    expect(await response.json()).toStrictEqual({ code: 'X' });
  });

  test('null and JSON without a token stay equal', async () => {
    expect(await (await stripTokens(json(null))).json()).toBeNull();
    expect(await (await stripTokens(json({ status: true }))).json()).toStrictEqual({ status: true });
  });

  test('no JSON: the same response, byte for byte', async () => {
    const original = new Response('Not Found token', { status: 404, headers: { 'content-type': 'text/plain' } });

    const response = await stripTokens(original);

    expect(response).toBe(original);
    expect(await response.text()).toBe('Not Found token');
  });

  test('invalid JSON with a JSON type: unchanged text and status', async () => {
    const response = await stripTokens(
      new Response('{broken', { status: 500, headers: { 'content-type': 'application/json' } }),
    );

    expect(response.status).toBe(500);
    expect(await response.text()).toBe('{broken');
  });
});
