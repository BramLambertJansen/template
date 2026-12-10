import { describe, expect, test } from 'vitest';
import { TEMPLATE_VERSION } from '../../shared/template-version.ts';
import { createApp } from './create-app.ts';
import { request } from './request.test-helper.ts';

test('GET /api/health returns { ok: true } and the template version', async () => {
  const response = await request(createApp(), '/api/health');

  expect(response.status).toBe(200);
  expect(await response.json()).toStrictEqual({ ok: true, version: TEMPLATE_VERSION });
});

test('unknown route returns 404', async () => {
  const response = await request(createApp(), '/api/unknown');

  expect(response.status).toBe(404);
});

describe('GET /api/ready (readiness, framework §3)', () => {
  test('database reachable: 200 with only { ok: true }', async () => {
    const response = await request(createApp({ ready: () => Promise.resolve(true) }), '/api/ready');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });

  test('database unreachable: 503 with only { ok: false }', async () => {
    const response = await request(createApp({ ready: () => Promise.resolve(false) }), '/api/ready');
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false });
  });

  test('without ready the route does not exist', async () => {
    const response = await request(createApp(), '/api/ready');
    expect(response.status).toBe(404);
  });
});

describe('requestId (ADR 0051)', () => {
  test('the server creates it itself: an X-Request-Id from the client is ignored', async () => {
    const response = await request(createApp(), '/api/does-not-exist', {
      headers: { 'X-Request-Id': 'chosen-by-the-client' },
    });
    const body: unknown = await response.json();
    const id = response.headers.get('x-request-id');
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(body).toEqual({ code: 'NOT_FOUND', requestId: id });
  });
});
