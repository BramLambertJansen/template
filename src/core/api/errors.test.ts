import { describe, expect, test } from 'vitest';
import { coreErrorCodes } from '../shared/errors.ts';
import { AppError, statusFor, translateDatabaseError } from './errors.ts';

// Database errors in one place (framework §6). Drizzle wraps the pg error as `cause` (DrizzleQueryError).
const pg = (code: string, message = 'details') => Object.assign(new Error(message), { code });
const wrapped = (cause: Error) => Object.assign(new Error('Failed query: …'), { cause });

describe('translateDatabaseError', () => {
  test.each([
    ['23505', 'ALREADY_EXISTS'],
    ['23503', 'NOT_FOUND'],
    ['42501', 'FORBIDDEN'],
  ])('%s → %s, also when wrapped by Drizzle', (code, expected) => {
    expect(translateDatabaseError(pg(code))).toMatchObject({ code: expected });
    expect(translateDatabaseError(wrapped(pg(code)))).toMatchObject({ code: expected });
  });

  test("raise exception 'LAST_ADMIN' (P0001) → LAST_ADMIN", () => {
    const translated = translateDatabaseError(wrapped(pg('P0001', 'LAST_ADMIN')));

    expect(translated).toBeInstanceOf(AppError);
    expect(translated).toMatchObject({ code: 'LAST_ADMIN' });
  });

  test('a P0001 with free text and another SQLSTATE stay unchanged', () => {
    const free = pg('P0001', 'something went wrong');
    const other = pg('40001');

    expect(translateDatabaseError(free)).toBe(free);
    expect(translateDatabaseError(other)).toBe(other);
  });

  test('statuses: core codes per the table, app codes 409', () => {
    expect([
      statusFor('UNAUTHENTICATED'),
      statusFor('MFA_REQUIRED'),
      statusFor('VALIDATION'),
      statusFor('LAST_ADMIN'),
    ]).toStrictEqual([401, 403, 400, 409]);
  });

  // ADR 0047 (OV-1): the generator makes handlers that throw NOT_IMPLEMENTED until the developer builds them.
  test('NOT_IMPLEMENTED is a base code with status 501', () => {
    expect(statusFor('NOT_IMPLEMENTED')).toBe(501);
  });

  // Spec uitgaande-client AC-16: partner errors get their own statuses; an app code stays 409.
  test('uitgaande-client/AC-16: UPSTREAM_INVALID 502, UPSTREAM_UNAVAILABLE 503, UPSTREAM_TIMEOUT 504; LAST_ADMIN stays 409', () => {
    expect([
      statusFor('UPSTREAM_INVALID'),
      statusFor('UPSTREAM_UNAVAILABLE'),
      statusFor('UPSTREAM_TIMEOUT'),
      statusFor('LAST_ADMIN'),
    ]).toStrictEqual([502, 503, 504, 409]);
  });

  test('uitgaande-client/AC-16: the UPSTREAM_* codes are base codes', () => {
    const core: readonly string[] = coreErrorCodes;

    expect(core).toEqual(expect.arrayContaining(['UPSTREAM_INVALID', 'UPSTREAM_UNAVAILABLE', 'UPSTREAM_TIMEOUT']));
  });
});
