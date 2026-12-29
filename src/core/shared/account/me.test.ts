import { validationTexts } from './validation-texts.ts';
import { describe, expect, test } from 'vitest';
import { MAX_NAME_LENGTH } from '../limits.ts';
import { renameInput } from './contracts.ts';

// Spec eigen-account: the name, with the limit from limits.ts.
describe('renameInput', () => {
  test('a name is trimmed', () => {
    expect(renameInput.parse({ name: '  Ada Lovelace ' })).toStrictEqual({ name: 'Ada Lovelace' });
  });

  test('empty or only spaces: "Enter a name."', () => {
    expect(renameInput.safeParse({ name: '  ' }).error?.issues[0]?.message).toBe(validationTexts.name);
  });

  test('exactly MAX_NAME_LENGTH is allowed; one more: "At most 100 characters."', () => {
    expect(renameInput.safeParse({ name: 'a'.repeat(MAX_NAME_LENGTH) }).success).toBe(true);
    expect(renameInput.safeParse({ name: 'a'.repeat(MAX_NAME_LENGTH + 1) }).error?.issues[0]?.message).toBe(
      validationTexts.maxLength(100),
    );
  });

  test('no other fields (image, id): strict', () => {
    expect(renameInput.safeParse({ name: 'Ada', image: 'x' }).success).toBe(false);
    expect(renameInput.safeParse({ name: 'Ada', id: 'other' }).success).toBe(false);
  });
});
