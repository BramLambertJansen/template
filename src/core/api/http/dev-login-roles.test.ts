import { afterEach, describe, expect, test, vi } from 'vitest';
import { defineRoles } from '../../shared/roles.ts';
import { createApp, type DevLogin } from './create-app.ts';
import { parseErrorBody } from './error-body.test-helper.ts';
import { request } from './request.test-helper.ts';

// POST /api/dev/login-as with a registry of the app (spec rollenregister, AC-15): every role from the registry works, a
// role outside the registry is 400 VALIDATION, and a failed dev login (seed not run) is a plain INTERNAL_ERROR.
const ORIGIN = 'http://localhost:5173';
const roles = defineRoles({ planner: { beheer: false }, eigenaar: { beheer: true }, toezicht: { beheer: true } });

afterEach(() => {
  vi.restoreAllMocks();
});

function post(body: string) {
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
    body,
  };
}

describe('/api/dev/login-as with a role registry', () => {
  test('rollenregister/AC-15: every role from the registry returns 204 and the session cookie of that role', async () => {
    const seen: string[] = [];
    const devLogin: DevLogin = (role) => {
      seen.push(role);
      return Promise.resolve([`__Host-auth.session_token=${role}; Path=/; Secure; HttpOnly`]);
    };
    const app = createApp({ appOrigin: ORIGIN, roles, devLogin });

    for (const role of roles.names) {
      const response = await request(app, '/api/dev/login-as', post(JSON.stringify({ role })));

      expect(response.status, role).toBe(204);
      expect(response.headers.getSetCookie(), role).toStrictEqual([
        `__Host-auth.session_token=${role}; Path=/; Secure; HttpOnly`,
      ]);
    }
    expect(seen).toStrictEqual([...roles.names]);
  });

  test('rollenregister/AC-15: a role outside the registry or a different spelling is 400 VALIDATION, devLogin not called', async () => {
    const devLogin = vi.fn<DevLogin>(() => Promise.resolve([]));
    const app = createApp({ appOrigin: ORIGIN, roles, devLogin });

    for (const body of [
      '{"role":"baas"}',
      '{"role":"Eigenaar"}',
      '{"role":""}',
      '{"role":"constructor"}',
      '{"role":1}',
      '{}',
    ]) {
      const response = await request(app, '/api/dev/login-as', post(body));

      expect([response.status, parseErrorBody(await response.json()).code], body).toStrictEqual([400, 'VALIDATION']);
    }
    expect(devLogin).not.toHaveBeenCalled();
  });

  test('rollenregister/AC-15: an extra field or a broken body is 400 VALIDATION (.strict())', async () => {
    const app = createApp({ appOrigin: ORIGIN, roles, devLogin: () => Promise.resolve([]) });

    for (const body of ['{"role":"planner","x":1}', 'broken']) {
      const response = await request(app, '/api/dev/login-as', post(body));

      expect([response.status, parseErrorBody(await response.json()).code], body).toStrictEqual([400, 'VALIDATION']);
    }
  });

  test('rollenregister/AC-15: a dev login that fails (role without a seed account) returns 500 INTERNAL_ERROR without details', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const devLogin: DevLogin = () =>
      Promise.reject(new Error('dev-login: /sign-in/email failed (is the seed running?)'));
    const app = createApp({ appOrigin: ORIGIN, roles, devLogin });

    const response = await request(app, '/api/dev/login-as', post('{"role":"planner"}'));
    const text = await response.text();

    expect(response.status).toBe(500);
    expect(parseErrorBody(JSON.parse(text)).code).toBe('INTERNAL_ERROR');
    expect(text).not.toContain('seed');
  });

  test('rollenregister/AC-15: without devLogin (outside local) the route does not exist, even with a registry', async () => {
    const response = await request(
      createApp({ appOrigin: ORIGIN, roles }),
      '/api/dev/login-as',
      post('{"role":"planner"}'),
    );

    expect(response.status).toBe(404);
  });
});
