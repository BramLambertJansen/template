import { describe, expect, test } from 'vitest';
import { createDevLogin, type DevAuthSteps } from './login-as.ts';
import { SEED_ADMIN_TOTP_SLEUTEL, SEED_DEMO_WACHTWOORD } from './seed-accounts.ts';
import { totpCode } from './totp.ts';
import { baseRoles } from '../../shared/roles.ts';

// The registry and the seed accounts the app passes in (spec rollenregister); here the default registry.
const config = {
  roles: baseRoles,
  seedAccounts: {
    user: { email: 'user@template.test', name: 'Local User' },
    admin: { email: 'admin@template.test', name: 'Local Administrator' },
  },
};

// The Better Auth steps simulated, to see the order, the cookies and the TOTP code. Against the real Better Auth
// (also: no rate limit when switching quickly): test/auth/dev-login.int.test.ts.
function fakeSteps(fail = false) {
  const calls: { step: string; body: unknown; cookie: string | null }[] = [];
  const steps: DevAuthSteps = {
    signIn: (email, password, headers) => {
      calls.push({ step: 'signIn', body: { email, password }, cookie: headers.get('cookie') });
      if (fail) return Promise.reject(new Error('dev-login: /sign-in/email failed (is the seed running?)'));
      return Promise.resolve(['__Host-auth.two_factor=tf1; Path=/; Secure; HttpOnly']);
    },
    verifyTotp: (code, headers) => {
      calls.push({ step: 'verifyTotp', body: { code }, cookie: headers.get('cookie') });
      return Promise.resolve(['__Host-auth.session_token=s1; Path=/; Secure; HttpOnly']);
    },
  };
  return { steps, calls };
}

describe('createDevLogin', () => {
  test('user: sign in with the seed account and the demo password, without the old cookies; the cookies go to the browser', async () => {
    const { steps, calls } = fakeSteps();
    const cookies = await createDevLogin(steps, config)('user', new Headers({ cookie: 'old=1' }));

    expect(calls).toStrictEqual([
      {
        step: 'signIn',
        body: { email: 'user@template.test', password: SEED_DEMO_WACHTWOORD },
        cookie: null,
      },
    ]);
    expect(cookies).toStrictEqual(['__Host-auth.two_factor=tf1; Path=/; Secure; HttpOnly']);
  });

  test('admin: then the TOTP step with the code from the fixed local secret and the cookie of step one', async () => {
    const { steps, calls } = fakeSteps();
    const cookies = await createDevLogin(steps, config)('admin', new Headers());

    expect(calls.map((call) => call.step)).toStrictEqual(['signIn', 'verifyTotp']);
    expect(calls[1]?.cookie).toBe('__Host-auth.two_factor=tf1');
    expect(calls[1]?.body).toStrictEqual({ code: totpCode(SEED_ADMIN_TOTP_SLEUTEL) });
    expect(cookies).toHaveLength(2);
  });

  test('a refused step fails hard (e.g. without a seed)', async () => {
    const { steps } = fakeSteps(true);

    await expect(createDevLogin(steps, config)('user', new Headers())).rejects.toThrow('is the seed running?');
  });
});

describe('totpCode', () => {
  test('RFC 6238 test vector (SHA-1): T=59 s gives 287082', () => {
    expect(totpCode('12345678901234567890', 59_000)).toBe('287082');
  });
});
