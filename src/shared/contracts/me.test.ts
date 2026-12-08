import { describe, expect, test } from 'vitest';
import { MAX_NAME_LENGTH } from '../limits.ts';
import { renameInput } from './me.ts';

// Spec eigen-account: the name, with the limit from limits.ts.
describe('renameInput', () => {
  test('een naam wordt getrimd', () => {
    expect(renameInput.parse({ name: '  Ada Lovelace ' })).toStrictEqual({ name: 'Ada Lovelace' });
  });

  test('leeg of alleen spaties: "Vul een naam in."', () => {
    expect(renameInput.safeParse({ name: '  ' }).error?.issues[0]?.message).toBe('Vul een naam in.');
  });

  test('precies MAX_NAME_LENGTH mag; één meer: "Hooguit 100 tekens."', () => {
    expect(renameInput.safeParse({ name: 'a'.repeat(MAX_NAME_LENGTH) }).success).toBe(true);
    expect(renameInput.safeParse({ name: 'a'.repeat(MAX_NAME_LENGTH + 1) }).error?.issues[0]?.message).toBe(
      'Hooguit 100 tekens.',
    );
  });

  test('geen andere velden (image, id): strict', () => {
    expect(renameInput.safeParse({ name: 'Ada', image: 'x' }).success).toBe(false);
    expect(renameInput.safeParse({ name: 'Ada', id: 'ander' }).success).toBe(false);
  });
});
