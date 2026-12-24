import { describe, expect, test } from 'vitest';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import { overrideTexts, type TextOverrides } from './override.ts';

const greet = (name: string) => `Dag ${name}`;

function fixture() {
  return {
    titel: 'Kop',
    greet,
    designSystem: { title: 'Design system', nested: { label: 'Label', other: 'Anders' } },
  };
}

type Kit = ReturnType<typeof fixture>;

// Overrides that the types refuse, to reach the checks of overrideTexts itself.
const wrong = (value: unknown) => unsafeCast<TextOverrides<Kit>>(value, 'a wrong override, on purpose');

describe('overrideTexts', () => {
  test('kit-app-parts/AC-10: without overrides the kit texts, with a nested one only that text differs', () => {
    const kit = fixture();

    expect(overrideTexts(kit, {})).toStrictEqual(fixture());
    const own = { designSystem: { nested: { label: 'Eigen' } } };
    expect(overrideTexts(kit, own)).toStrictEqual({
      titel: 'Kop',
      greet,
      designSystem: { title: 'Design system', nested: { label: 'Eigen', other: 'Anders' } },
    });
    expect(kit).toStrictEqual(fixture());
    expect(own).toStrictEqual({ designSystem: { nested: { label: 'Eigen' } } });
  });

  test.each([
    ['titel2', { titel2: 'x' }],
    ['designSystem.titel', { designSystem: { titel: 'x' } }],
    ['designSystem.nested.lable', { designSystem: { nested: { lable: 'x' } } }],
  ])('kit-app-parts/AC-11: the unknown key %s throws with its path', (path, own) => {
    expect(() => overrideTexts(fixture(), wrong(own))).toThrow(path);
  });

  test.each([
    ['a text where the kit has a function', 'greet', { greet: 'x' }],
    ['a text where the kit has a group', 'designSystem.nested', { designSystem: { nested: 'x' } }],
    ['a function where the kit has a text', 'designSystem.title', { designSystem: { title: () => 'x' } }],
    ['a function where the kit has a group', 'designSystem.nested', { designSystem: { nested: () => 'x' } }],
    ['a group where the kit has a function', 'greet', { greet: { a: 'x' } }],
    ['a group where the kit has a text', 'designSystem.title', { designSystem: { title: { a: 'x' } } }],
  ])('kit-app-parts/AC-12: %s throws with the path %s', (_case, path, own) => {
    expect(() => overrideTexts(fixture(), wrong(own))).toThrow(path);
  });
});
