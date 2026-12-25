import { describe, expect, test } from 'vitest';
import { loginInput, totpInput } from './auth.ts';

describe('form schemas around login', () => {
  test('TOTP: exactly 6 digits; login: a valid email address and a password', () => {
    expect(totpInput.safeParse({ code: '123456' }).success).toBe(true);
    expect(totpInput.safeParse({ code: '12345a' }).success).toBe(false);
    expect(loginInput.safeParse({ email: 'a@example.test', password: 'x' }).success).toBe(true);
    expect(loginInput.safeParse({ email: 'no-address', password: 'x' }).success).toBe(false);
  });
});
