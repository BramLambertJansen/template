import { expect, test } from 'vitest';
import { errors } from './errors.ts';

test('the account codes from spec accountbeheer are in the register', () => {
  for (const code of [
    'INVALID_CREDENTIALS',
    'INVALID_TOTP',
    'AUTH_BUSY',
    'INVITATION_INVALID',
    'ALREADY_ACTIVE',
    'LAST_ADMIN',
    'MFA_REQUIRED',
    // Spec accountbeheer-uitbreiding, ADR 0043.
    'OWN_ACCOUNT',
    'ACCOUNT_INVITED',
    'ACCOUNT_BLOCKED',
  ]) {
    expect(errors.is(code)).toBe(true);
  }
});
