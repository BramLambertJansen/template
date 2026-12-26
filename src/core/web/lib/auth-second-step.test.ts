import { describe, expect, test } from 'vitest';
import { authErrorCode } from './auth.ts';

// The two steps after the password (brief login messages): what a refusal from Better Auth or from the app's own hooks
// means for enrolment and for a code. Beside auth.test.ts.
describe('authErrorCode: the second step of a sign-in', () => {
  test('enableTotp: only INVALID_PASSWORD is INVALID_CREDENTIALS, a 401 is UNAUTHENTICATED, a 429 and CSRF_REJECTED stay, any other 4xx is INTERNAL_ERROR', () => {
    const code = (status: number, server?: string) => authErrorCode('enableTotp', { status, code: server });

    expect(code(400, 'INVALID_PASSWORD')).toBe('INVALID_CREDENTIALS');
    expect(code(401, 'UNAUTHENTICATED')).toBe('UNAUTHENTICATED');
    expect(code(401)).toBe('UNAUTHENTICATED');
    expect(code(429)).toBe('RATE_LIMITED');
    expect(code(403, 'CSRF_REJECTED')).toBe('CSRF_REJECTED');
    expect(code(400, 'TWO_FACTOR_ALREADY_ENABLED')).toBe('INTERNAL_ERROR');
    expect(code(403, 'ACCOUNT_BLOCKED')).toBe('INTERNAL_ERROR');
    expect(code(400)).toBe('INTERNAL_ERROR');
  });

  test('verifyTotp: the server code UNAUTHENTICATED is UNAUTHENTICATED and ACCOUNT_BLOCKED stays INVALID_TOTP', () => {
    expect(authErrorCode('verifyTotp', { status: 401, code: 'UNAUTHENTICATED' })).toBe('UNAUTHENTICATED');
    expect(authErrorCode('verifyTotp', { status: 403, code: 'ACCOUNT_BLOCKED' })).toBe('INVALID_TOTP');
    // Not for a recovery code: there the server answers UNAUTHENTICATED when session_version rose (ADR 0113).
    expect(authErrorCode('verifyBackupCode', { status: 401, code: 'UNAUTHENTICATED' })).toBe('INVALID_BACKUP_CODE');
  });

  test('the attempt limit of one sign-in is RATE_LIMITED, for a TOTP code and for a recovery code', () => {
    const failure = { status: 400, code: 'TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE' };

    expect(authErrorCode('verifyTotp', failure)).toBe('RATE_LIMITED');
    expect(authErrorCode('verifyBackupCode', failure)).toBe('RATE_LIMITED');
  });
});
