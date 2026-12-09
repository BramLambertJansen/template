import { describe, expect, test, vi } from 'vitest';
import { MAX_BODY_BYTES } from '../../shared/limits.ts';
import { appWith, defineRoute, notesContract } from '../route/fixture.test-helper.ts';
import { createApp } from './create-app.ts';
import { request } from './request.test-helper.ts';
import { parseErrorBody } from './error-body.test-helper.ts';

// Framework §6: to the outside only `{ code, requestId }`, never a stack trace; bodyLimit; secureHeaders for /api.
const json = { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' };

describe('createApp: hardening', () => {
  test('an error in a route returns 500 with only code and requestId', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const boom = defineRoute(notesContract, () => {
      throw new Error('secret details with SQL');
    });
    const { app } = appWith({ role: 'user', sessionStrength: 'password' }, [boom]);

    const response = await request(app, '/api/notes/n1');
    const body: unknown = await response.json();

    expect(response.status).toBe(500);
    expect(parseErrorBody(body).code).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(body)).not.toContain('secret');
    expect(error).toHaveBeenCalledOnce();
    error.mockRestore();
  });

  test('an error with an email address in message and detail does not leak to the log, the requestId does', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const boom = defineRoute(notesContract, () => {
        throw Object.assign(new Error('duplicate key value (alice@example.com)'), {
          code: '23505',
          detail: 'Key (email)=(alice@example.com) already exists.',
        });
      });
      const { app } = appWith({ role: 'user', sessionStrength: 'password' }, [boom]);

      const response = await request(app, '/api/notes/n1');
      const body = parseErrorBody(await response.json());

      expect(response.status).toBe(500);
      expect(body.code).toBe('INTERNAL_ERROR');
      expect(error).toHaveBeenCalledOnce();
      const logged = JSON.stringify(error.mock.calls);
      expect(logged).toContain(body.requestId);
      expect(logged).toContain('/api/notes/:id');
      expect(logged).not.toContain('/notes/n1');
      expect(logged).not.toContain('alice');
      expect(logged).not.toContain('example.com');
      expect(logged).not.toContain('detail');
      expect(logged).not.toContain('already exists');
      expect(logged).not.toContain('"stack"');
    } finally {
      error.mockRestore();
    }
  });

  test('unknown route returns NOT_FOUND with requestId', async () => {
    const response = await request(createApp(), '/api/unknown');

    expect(parseErrorBody(await response.json()).code).toBe('NOT_FOUND');
  });

  test('a body that is too large returns 413 PAYLOAD_TOO_LARGE', async () => {
    const response = await request(createApp(), '/api/x', {
      method: 'POST',
      headers: json,
      body: 'x'.repeat(MAX_BODY_BYTES + 1),
    });

    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ code: 'PAYLOAD_TOO_LARGE' });
  });

  test('every response has secureHeaders and an X-Request-Id', async () => {
    const response = await request(createApp(), '/api/health');

    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('x-frame-options')).toBe('SAMEORIGIN');
    expect(response.headers.get('x-request-id')).toMatch(/.+/);
  });
});
