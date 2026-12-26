import { describe, expect, test } from 'vitest';
import { changeEmailInput, changePasswordInput } from '#core/shared/account/schemas.ts';
import { MAX_PASSWORD_LENGTH } from '#core/shared/limits.ts';
import { MAX_EMAIL_LENGTH } from '../limits.ts';
import { loginInput } from './auth.ts';

const password = 'a'.repeat(MAX_PASSWORD_LENGTH);
const email = `${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(56)}.test`;

describe.each([
  {
    name: 'login',
    schema: loginInput,
    field: 'password',
    maximum: MAX_PASSWORD_LENGTH,
    value: password,
    input: (value: string) => ({ email: 'a@example.test', password: value }),
  },
  {
    name: 'current password when changing',
    schema: changePasswordInput,
    field: 'huidig',
    maximum: MAX_PASSWORD_LENGTH,
    value: password,
    input: (value: string) => ({ huidig: value, nieuw: password, herhaal: password }),
  },
  {
    name: 'change email address',
    schema: changeEmailInput,
    field: 'email',
    maximum: MAX_EMAIL_LENGTH,
    value: email,
    input: (value: string) => ({ email: value }),
  },
])('$name', ({ schema, field, maximum, value, input }) => {
  test('accepts the existing length limit', () => {
    expect(value).toHaveLength(maximum);
    expect(schema.safeParse(input(value)).success).toBe(true);
  });

  test('shows a Dutch message above the length limit', () => {
    const result = schema.safeParse(input(`${value}a`));
    expect(result.error?.issues.map((issue) => ({ path: issue.path, message: issue.message }))).toEqual([
      { path: [field], message: `Hooguit ${String(maximum)} tekens.` },
    ]);
  });
});
