import { validationTexts } from './validation-texts.ts';
import { describe, expect, test } from 'vitest';
import { MIN_PASSWORD_LENGTH } from '../limits.ts';
import { loginInput, newPasswordInput, totpInput } from './schemas.ts';

describe('form schemas around login', () => {
  test('TOTP: exactly 6 digits; login: a valid email address and a password', () => {
    expect(totpInput.safeParse({ code: '123456' }).success).toBe(true);
    expect(totpInput.safeParse({ code: '12345a' }).success).toBe(false);
    expect(loginInput.safeParse({ email: 'a@example.test', password: 'x' }).success).toBe(true);
    expect(loginInput.safeParse({ email: 'no-address', password: 'x' }).success).toBe(false);
  });

  test('setting a password: the limit is MIN_PASSWORD_LENGTH from limits.ts (spec: at least 12)', () => {
    const exact = 'a'.repeat(MIN_PASSWORD_LENGTH);
    const short = 'a'.repeat(MIN_PASSWORD_LENGTH - 1);

    expect(MIN_PASSWORD_LENGTH).toBe(12);
    expect(newPasswordInput.safeParse({ password: exact, repeat: exact }).success).toBe(true);
    expect(newPasswordInput.safeParse({ password: short, repeat: short }).error?.issues[0]?.message).toBe(
      validationTexts.minLength(12),
    );
  });

  test('repeating the password: a difference gives the spec text on the second field', () => {
    const result = newPasswordInput.safeParse({ password: 'a'.repeat(12), repeat: 'b'.repeat(12) });

    expect(result.error?.issues.map((issue) => [issue.path.join('.'), issue.message])).toStrictEqual([
      ['repeat', validationTexts.passwordsDiffer],
    ]);
  });
});
