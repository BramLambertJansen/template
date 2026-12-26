import { expect, test } from 'vitest';
import { changeEmailInput } from '#core/shared/account/schemas.ts';
import * as core from '#core/shared/limits.ts';
import { MAX_EMAIL_LENGTH } from './limits.ts';

// Spec e-maillengte/AC-5: one limit (RFC 5321) in core; the app passes it on and the form imposes the same limit.
test('e-maillengte/AC-5: MAX_EMAIL_LENGTH is a hard limit of 254 in core and the app passes that value on', () => {
  expect(core.MAX_EMAIL_LENGTH).toBe(254);
  expect(MAX_EMAIL_LENGTH).toBe(core.MAX_EMAIL_LENGTH);
});

test('e-maillengte/AC-5: the form lets 254 characters through and rejects 255', () => {
  const at = (length: number) => {
    const prefix = `${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.`;
    return `${prefix}${'d'.repeat(length - prefix.length - '.test'.length)}.test`;
  };
  expect(changeEmailInput.safeParse({ email: at(core.MAX_EMAIL_LENGTH) }).success).toBe(true);
  expect(changeEmailInput.safeParse({ email: at(core.MAX_EMAIL_LENGTH + 1) }).success).toBe(false);
});
