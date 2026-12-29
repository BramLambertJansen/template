import { describe, expect, test } from 'vitest';
import { createAccountContracts } from '../../shared/account/contracts.ts';
import { defineAccountPaths } from '../../shared/account/paths.ts';
import { definePermissions } from '../../shared/can.ts';
import { defineRoles } from '../../shared/roles.ts';
import { accountTexts } from '../copy/account.ts';
import { createAccountWeb } from './create-account-web.ts';

const roles = defineRoles({});
const { safeRedirect } = createAccountWeb({
  permissions: definePermissions(roles, {}),
  contracts: createAccountContracts(roles),
  paths: defineAccountPaths({}),
  texts: accountTexts,
  roleLabels: {},
});

describe('safeRedirect', () => {
  test.each([
    undefined,
    '',
    'account',
    'https://example.test/account',
    'javascript:alert(1)',
    '//example.test/account',
    '/\\example.test/account',
    '/\\\\example.test/account',
    '/\t/example.test/account',
    '/\n/example.test/account',
    '/\r/example.test/account',
    '/\\[invalid',
    '/\\redirect.invalid/account',
    '/\t/redirect.invalid/account',
  ])('refuses an external or invalid return path: %j', (target) => {
    expect(safeRedirect(target)).toBeNull();
  });

  test.each(['/login', '/login?redirect=%2Faccount', '/login#formulier', '/account/../login', '/%2e/login'])(
    'refuses a return path to the login page: %s',
    (target) => {
      expect(safeRedirect(target)).toBeNull();
    },
  );

  test.each(['/', '/account', '/admin/accounts?q=Anna#lijst', '/account?next=https%3A%2F%2Fexample.test'])(
    'keeps an internal return path including search parameters and fragment: %s',
    (target) => {
      expect(safeRedirect(target)).toBe(target);
    },
  );
});
