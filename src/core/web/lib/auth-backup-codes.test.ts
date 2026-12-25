import { describe, expect, test } from 'vitest';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import { authErrorCode } from './auth.ts';

// Steps for recovery codes (spec accountbeheer-uitbreiding, paragraph "Recovery codes", ADR 0113). The steps do not
// exist in the type `Step` yet; the test reads them as that type, so it compiles and fails on the assertion.
type Step = Parameters<typeof authErrorCode>[0];
const verifyBackupCode = unsafeCast<Step>('verifyBackupCode', 'the step exists only after the build of accounts/AC-17');
const generateBackupCodes = unsafeCast<Step>(
  'generateBackupCodes',
  'the step exists only after the build of accounts/AC-18',
);

describe('authErrorCode: recovery code at sign-in (step verifyBackupCode)', () => {
  test('accounts/AC-17: without a pending sign-in attempt (INVALID_TWO_FACTOR_COOKIE) it is UNAUTHENTICATED: back to sign-in', () => {
    expect(authErrorCode(verifyBackupCode, { status: 401, code: 'INVALID_TWO_FACTOR_COOKIE' })).toBe('UNAUTHENTICATED');
  });

  test('accounts/AC-17: every other error is INVALID_BACKUP_CODE, also a missing or unknown code', () => {
    expect(authErrorCode(verifyBackupCode, { status: 401, code: 'INVALID_BACKUP_CODE' })).toBe('INVALID_BACKUP_CODE');
    expect(authErrorCode(verifyBackupCode, { status: 400, code: 'VALIDATION' })).toBe('INVALID_BACKUP_CODE');
    expect(authErrorCode(verifyBackupCode, { status: 403, code: 'ACCOUNT_BLOCKED' })).toBe('INVALID_BACKUP_CODE');
    expect(authErrorCode(verifyBackupCode, { status: 401 })).toBe('INVALID_BACKUP_CODE');
  });

  test('accounts/AC-17: too many attempts stays RATE_LIMITED and a server error INTERNAL_ERROR', () => {
    expect(authErrorCode(verifyBackupCode, { status: 429 })).toBe('RATE_LIMITED');
    expect(authErrorCode(verifyBackupCode, { status: 500 })).toBe('INTERNAL_ERROR');
  });
});

describe('authErrorCode: making new recovery codes (step generateBackupCodes)', () => {
  test('accounts/AC-18: a wrong password is WRONG_PASSWORD', () => {
    expect(authErrorCode(generateBackupCodes, { status: 400, code: 'INVALID_PASSWORD' })).toBe('WRONG_PASSWORD');
  });

  test('accounts/AC-21: MFA_REQUIRED stays MFA_REQUIRED', () => {
    expect(authErrorCode(generateBackupCodes, { status: 403, code: 'MFA_REQUIRED' })).toBe('MFA_REQUIRED');
  });

  test('accounts/AC-18: too many attempts stays RATE_LIMITED', () => {
    expect(authErrorCode(generateBackupCodes, { status: 429 })).toBe('RATE_LIMITED');
  });
});
