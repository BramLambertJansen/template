import { describe, expect, test, vi } from 'vitest';
import { createApp, type DevLogin } from './create-app.ts';
import { parseErrorBody } from './error-body.test-helper.ts';
import { request } from './request.test-helper.ts';
import { baseRoles } from '../../shared/roles.ts';

// POST /api/dev/login-as (ADR 0043): exists only when server.ts passes a devLogin (APP_ENV=local).
const ORIGIN = 'http://localhost:5173';
const calls: string[] = [];
const devLogin: DevLogin = (role) => {
  calls.push(role);
  return Promise.resolve([`__Host-auth.session_token=${role}; Path=/; Secure; HttpOnly`]);
};

function post(body: string, site = 'same-origin') {
  return { method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': site }, body };
}

describe('/api/dev/login-as', () => {
  test('without devLogin (outside local): 404', async () => {
    const response = await request(createApp({ appOrigin: ORIGIN }), '/api/dev/login-as', post('{"role":"user"}'));

    expect(response.status).toBe(404);
  });

  test('accounts/AC-61: { role } gives 204 and the session cookie of the dev login, called with that role', async () => {
    const app = createApp({ appOrigin: ORIGIN, roles: baseRoles, devLogin });
    const response = await request(app, '/api/dev/login-as', post('{"role":"admin"}'));

    expect(response.status).toBe(204);
    expect(response.headers.getSetCookie()).toStrictEqual([
      '__Host-auth.session_token=admin; Path=/; Secure; HttpOnly',
    ]);
    expect(calls.at(-1)).toBe('admin');
  });

  test('an unknown role or an extra field: 400 VALIDATION', async () => {
    const app = createApp({ appOrigin: ORIGIN, roles: baseRoles, devLogin });

    for (const body of ['{"role":"baas"}', '{"role":"user","x":1}', 'broken']) {
      const response = await request(app, '/api/dev/login-as', post(body));
      expect([response.status, parseErrorBody(await response.json()).code]).toStrictEqual([400, 'VALIDATION']);
    }
  });

  test('accounts/AC-62: the old key rol, alone or next to role: 400 VALIDATION, no cookie, dev login not called', async () => {
    const spy = vi.fn(devLogin);
    const app = createApp({ appOrigin: ORIGIN, roles: baseRoles, devLogin: spy });

    for (const body of ['{"rol":"admin"}', '{"role":"admin","rol":"admin"}']) {
      const response = await request(app, '/api/dev/login-as', post(body));

      expect(response.status, body).toBe(400);
      expect(parseErrorBody(await response.json()).code, body).toBe('VALIDATION');
      expect(response.headers.getSetCookie(), body).toStrictEqual([]);
    }
    expect(spy).not.toHaveBeenCalled();
  });

  test('cross-site: refused by the CSRF check, like every POST', async () => {
    const response = await request(
      createApp({ appOrigin: ORIGIN, roles: baseRoles, devLogin }),
      '/api/dev/login-as',
      post('{"role":"user"}', 'cross-site'),
    );

    expect(response.status).toBe(403);
  });
});
