import { describe, expect, test, vi } from 'vitest';
import { safeRequestId } from '../../shared/request-id.ts';
import { appWith, defineRoute, notesContract } from '../route/fixture.test-helper.ts';
import { createApp } from './create-app.ts';
import { parseErrorBody } from './error-body.test-helper.ts';
import { request } from './request.test-helper.ts';

// Spec foutreferentie: the web client shows only a requestId that safeRequestId accepts; the server must use that form.
describe('createApp: shape of the requestId', () => {
  test('foutreferentie/AC-16: a route that throws returns a requestId that the web client accepts', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const boom = defineRoute(notesContract, () => {
        throw new Error('boom');
      });
      const { app } = appWith({ role: 'user', sessionStrength: 'password' }, [boom]);
      const { requestId } = parseErrorBody(await (await request(app, '/api/notes/n1')).json());

      expect(safeRequestId(requestId)).toBe(requestId);
    } finally {
      error.mockRestore();
    }
  });

  test('foutreferentie/AC-16: an unknown route returns a requestId that the web client accepts', async () => {
    const { requestId } = parseErrorBody(await (await request(createApp(), '/api/unknown')).json());

    expect(safeRequestId(requestId)).toBe(requestId);
  });
});
