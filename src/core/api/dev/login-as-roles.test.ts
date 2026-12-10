import { describe, expect, test } from 'vitest';
import { defineRoles } from '../../shared/roles.ts';
import { createDevLogin, type DevAuthSteps } from './login-as.ts';
import { SEED_ADMIN_TOTP_SLEUTEL, SEED_DEMO_WACHTWOORD } from './seed-accounts.ts';
import { totpCode } from './totp.ts';

// createDevLogin(steps, { roles, seedAccounts }) (spec rollenregister, AC-15): the seed account comes from the app's
// table, and every admin role gets the TOTP step with the same key after the password (MFA session); another role not.
// Against the real Better Auth: test/auth/dev-login.int.test.ts.
const roles = defineRoles({ planner: { beheer: false }, eigenaar: { beheer: true }, toezicht: { beheer: true } });
const seedAccounts = {
  user: { email: 'user@template.test', name: 'Local User' },
  admin: { email: 'admin@template.test', name: 'Local Administrator' },
  planner: { email: 'planner@template.test', name: 'Local Planner' },
  eigenaar: { email: 'owner@template.test', name: 'Local Owner' },
  toezicht: { email: 'supervision@template.test', name: 'Local Supervision' },
};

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

describe('createDevLogin with a role registry', () => {
  test('rollenregister/AC-15: planner (not an admin role): only the password of the seed account of that role, no TOTP step', async () => {
    const { steps, calls } = fakeSteps();
    const cookies = await createDevLogin(steps, { roles, seedAccounts })('planner', new Headers({ cookie: 'old=1' }));

    expect(calls).toStrictEqual([
      { step: 'signIn', body: { email: 'planner@template.test', password: SEED_DEMO_WACHTWOORD }, cookie: null },
    ]);
    expect(cookies).toStrictEqual(['__Host-auth.two_factor=tf1; Path=/; Secure; HttpOnly']);
  });

  test.each(['admin', 'eigenaar', 'toezicht'] as const)(
    'rollenregister/AC-15: admin role %s: then the TOTP step with the one key for every admin role, the cookies to the browser',
    async (role) => {
      const { steps, calls } = fakeSteps();
      const cookies = await createDevLogin(steps, { roles, seedAccounts })(role, new Headers());

      expect(calls.map((call) => call.step)).toStrictEqual(['signIn', 'verifyTotp']);
      expect(calls[0]?.body).toStrictEqual({ email: seedAccounts[role].email, password: SEED_DEMO_WACHTWOORD });
      expect(calls[1]?.cookie).toBe('__Host-auth.two_factor=tf1');
      expect(calls[1]?.body).toStrictEqual({ code: totpCode(SEED_ADMIN_TOTP_SLEUTEL) });
      expect(cookies).toHaveLength(2);
    },
  );

  test('rollenregister/AC-15: user: only the password, even though the role is in a registry with admin roles', async () => {
    const { steps, calls } = fakeSteps();
    await createDevLogin(steps, { roles, seedAccounts })('user', new Headers());

    expect(calls.map((call) => call.step)).toStrictEqual(['signIn']);
  });

  test('rollenregister/AC-15: a role whose seed account does not exist (seed not run) fails hard', async () => {
    const { steps } = fakeSteps(true);

    await expect(createDevLogin(steps, { roles, seedAccounts })('planner', new Headers())).rejects.toThrow(
      'is the seed running?',
    );
  });

  test('rollenregister/AC-15: an admin role that already fails at the password does not ask for a TOTP code', async () => {
    const { steps, calls } = fakeSteps(true);

    await expect(createDevLogin(steps, { roles, seedAccounts })('eigenaar', new Headers())).rejects.toThrow();
    expect(calls.map((call) => call.step)).toStrictEqual(['signIn']);
  });
});
