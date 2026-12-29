import { expect, test } from 'vitest';
import { MAX_EMAIL_LENGTH } from '../limits.ts';
import { createAccountSchemas } from './schemas.ts';
import { validationTextSets } from './validation-texts.ts';

// The subject is the Dutch message, so the set is named.
const { loginInput } = createAccountSchemas(validationTextSets.nl);

function emailOfLength(length: number) {
  const prefix = `${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.`;
  const suffix = '.test';
  return `${prefix}${'d'.repeat(length - prefix.length - suffix.length)}${suffix}`;
}

test('login accepts a valid email address at the shared length limit', () => {
  const email = emailOfLength(MAX_EMAIL_LENGTH);
  expect(email).toHaveLength(MAX_EMAIL_LENGTH);
  expect(loginInput.safeParse({ email, password: 'x' }).success).toBe(true);
});

test('login rejects an email address above the shared length limit with a Dutch message', () => {
  const result = loginInput.safeParse({ email: emailOfLength(MAX_EMAIL_LENGTH + 1), password: 'x' });
  expect(result.success).toBe(false);
  expect(result.error?.issues).toContainEqual(
    expect.objectContaining({ path: ['email'], message: `Hooguit ${String(MAX_EMAIL_LENGTH)} tekens.` }),
  );
});
