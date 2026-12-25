import { describe, expect, test } from 'vitest';
import { authErrorCode } from './auth.ts';

// Errors from Better Auth → error codes from the registry (spec accountbeheer, edge cases).
describe('authErrorCode', () => {
  test('sign-in: an unknown address and a wrong password give the same code', () => {
    expect(authErrorCode('signIn', { status: 401, code: 'INVALID_EMAIL_OR_PASSWORD' })).toBe('INVALID_CREDENTIALS');
    expect(authErrorCode('signIn', { status: 400, code: 'INVALID_EMAIL' })).toBe('INVALID_CREDENTIALS');
  });

  test('sign-in: a blocked account (403 or 401, ACCOUNT_BLOCKED) does not leak and gives INVALID_CREDENTIALS', () => {
    expect(authErrorCode('signIn', { status: 403, code: 'ACCOUNT_BLOCKED' })).toBe('INVALID_CREDENTIALS');
    expect(authErrorCode('signIn', { status: 401, code: 'ACCOUNT_BLOCKED' })).toBe('INVALID_CREDENTIALS');
  });

  test('too many attempts: RATE_LIMITED, at every step', () => {
    for (const step of ['signIn', 'verifyTotp', 'setPassword'] as const) {
      expect(authErrorCode(step, { status: 429 })).toBe('RATE_LIMITED');
    }
  });

  test('TOTP: a wrong code is INVALID_TOTP; without a pending sign-in attempt UNAUTHENTICATED', () => {
    expect(authErrorCode('verifyTotp', { status: 401, code: 'INVALID_CODE' })).toBe('INVALID_TOTP');
    expect(authErrorCode('verifyTotp', { status: 401, code: 'INVALID_TWO_FACTOR_COOKIE' })).toBe('UNAUTHENTICATED');
  });

  test('setting a password: one message for every invalid token; too short is VALIDATION', () => {
    expect(authErrorCode('setPassword', { status: 400, code: 'INVALID_TOKEN' })).toBe('INVITATION_INVALID');
    expect(authErrorCode('setPassword', { status: 400, code: 'PASSWORD_TOO_SHORT' })).toBe('VALIDATION');
  });

  test('a CSRF refusal (other origin) stays CSRF_REJECTED, also at sign-in', () => {
    expect(authErrorCode('signIn', { status: 403, code: 'CSRF_REJECTED' })).toBe('CSRF_REJECTED');
  });

  test('a server error stays INTERNAL_ERROR', () => {
    expect(authErrorCode('signIn', { status: 500 })).toBe('INTERNAL_ERROR');
  });
});
