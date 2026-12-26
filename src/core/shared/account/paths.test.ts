import { describe, expect, test } from 'vitest';
import { defineAccountPaths } from './paths.ts';

// Spec account-module, "Public surface" and "Wrong path".
const DEFAULTS = {
  login: '/login',
  invitation: '/uitnodiging',
  account: '/account',
  emailConfirm: '/email-bevestigen',
  accounts: '/admin/accounts',
  home: '/',
  adminHome: '/admin',
};

const WRONG = [
  ['without a leading slash', 'aanmelden'],
  ['with a query', '/aanmelden?x=1'],
  ['with a hash', '/aanmelden#x'],
  ['with a colon parameter', '/aanmelden/:id'],
  ['with a dollar parameter', '/aanmelden/$id'],
  ['with a capital', '/Aanmelden'],
  ['with a trailing slash', '/aanmelden/'],
  ['equal to /api', '/api'],
  ['below /api/', '/api/aanmelden'],
  ['equal to /assets', '/assets'],
  ['below /assets/', '/assets/aanmelden'],
] as const;

const KEYS = ['login', 'invitation', 'account', 'emailConfirm', 'accounts', 'home', 'adminHome'] as const;

describe('defineAccountPaths', () => {
  test("account-module/AC-12: without own values it gives today's paths", () => {
    expect(defineAccountPaths({})).toStrictEqual(DEFAULTS);
  });

  test('account-module/AC-12: an own value replaces only its own key', () => {
    expect(defineAccountPaths({ login: '/aanmelden-2' })).toStrictEqual({ ...DEFAULTS, login: '/aanmelden-2' });
  });

  test.each(KEYS.flatMap((key) => WRONG.map(([why, value]) => ({ key, why, value }))))(
    'account-module/AC-12: $key $why ($value) throws with the key name',
    ({ key, value }) => {
      expect(() => defineAccountPaths({ [key]: value })).toThrow(key);
    },
  );

  test.each([
    [{ login: '/admin/accounts' }, /'(login|accounts)'/],
    [{ accounts: '/admin' }, /'(accounts|adminHome)'/],
    [{ login: '/zelfde', home: '/zelfde' }, /'(login|home)'/],
    [{ home: '/admin' }, /'(home|adminHome)'/],
  ])('account-module/AC-12: a value used twice (%j) throws with a key name', (own, key) => {
    expect(() => defineAccountPaths(own)).toThrow(key);
  });

  test('account-module/AC-12: /api-uitleg is accepted, it is not below /api/', () => {
    expect(defineAccountPaths({ login: '/api-uitleg' })).toStrictEqual({ ...DEFAULTS, login: '/api-uitleg' });
  });
});
