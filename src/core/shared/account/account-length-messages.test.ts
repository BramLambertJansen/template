import { describe, expect, test } from 'vitest';
import { MAX_EMAIL_LENGTH, MAX_PASSWORD_LENGTH } from '../limits.ts';
import { createAccountSchemas } from './schemas.ts';
import { validationTextSets } from './validation-texts.ts';

// The subject is the Dutch message, so the set is named.
const { changeEmailInput, changePasswordInput, loginInput } = createAccountSchemas(validationTextSets.nl);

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
    field: 'current',
    maximum: MAX_PASSWORD_LENGTH,
    value: password,
    input: (value: string) => ({ current: value, newPassword: password, repeat: password }),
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
