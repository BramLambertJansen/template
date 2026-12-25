import { describe, expect, test } from 'vitest';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import { authErrorCode } from './auth.ts';

// Step resetPassword (spec accountbeheer-uitbreiding, "Also affects": same call as setPassword, different error code).
// The step does not exist in the type `Step` yet; the test reads it as that type, so it compiles and fails on the
// assertion.
type Step = Parameters<typeof authErrorCode>[0];
const resetPassword = unsafeCast<Step>('resetPassword', 'the step exists only after the build of accounts/AC-16');

describe('authErrorCode: new password through a reset link (step resetPassword)', () => {
  test('accounts/AC-16: a password that is too short or too long is VALIDATION', () => {
    expect(authErrorCode(resetPassword, { status: 400, code: 'PASSWORD_TOO_SHORT' })).toBe('VALIDATION');
    expect(authErrorCode(resetPassword, { status: 400, code: 'PASSWORD_TOO_LONG' })).toBe('VALIDATION');
  });

  test('accounts/AC-16: every other 4xx (expired, used or unknown token) is RESET_LINK_INVALID', () => {
    expect(authErrorCode(resetPassword, { status: 400, code: 'INVALID_TOKEN' })).toBe('RESET_LINK_INVALID');
    expect(authErrorCode(resetPassword, { status: 400 })).toBe('RESET_LINK_INVALID');
    expect(authErrorCode(resetPassword, { status: 403, code: 'ACCOUNT_BLOCKED' })).toBe('RESET_LINK_INVALID');
  });

  test('accounts/AC-16: too many attempts stays RATE_LIMITED and a server error INTERNAL_ERROR', () => {
    expect(authErrorCode(resetPassword, { status: 429 })).toBe('RATE_LIMITED');
    expect(authErrorCode(resetPassword, { status: 500 })).toBe('INTERNAL_ERROR');
  });

  test('accounts/AC-16: setPassword stays INVITATION_INVALID for an invalid token', () => {
    expect(authErrorCode('setPassword', { status: 400, code: 'INVALID_TOKEN' })).toBe('INVITATION_INVALID');
    expect(authErrorCode('setPassword', { status: 400, code: 'PASSWORD_TOO_SHORT' })).toBe('VALIDATION');
  });
});

test('accounts/AC-28: only a busy password link gets the retry message', () => {
  const busy = { status: 503, code: 'AUTH_BUSY' };
  expect(authErrorCode('setPassword', busy)).toBe('AUTH_BUSY');
  expect(authErrorCode('resetPassword', busy)).toBe('AUTH_BUSY');
  expect(authErrorCode('signIn', busy)).toBe('INTERNAL_ERROR');
  expect(authErrorCode('setPassword', { status: 503 })).toBe('INTERNAL_ERROR');
});
