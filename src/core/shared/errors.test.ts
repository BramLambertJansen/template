import { describe, expect, test } from 'vitest';
import { coreErrorCodes, defineErrorCodes } from './errors.ts';

describe('defineErrorCodes (extension point, ADR 0040)', () => {
  test('an app adds codes without changing core', () => {
    const registry = defineErrorCodes(['NOTE_LOCKED']);

    expect(registry.codes).toStrictEqual([...coreErrorCodes, 'NOTE_LOCKED']);
    expect(registry.is('NOTE_LOCKED')).toBe(true);
    expect(registry.is('FORBIDDEN')).toBe(true);
    expect(registry.is('ONBEKEND')).toBe(false);
  });

  test.each([
    [['FORBIDDEN'], 'already exists in core'],
    [['note_locked'], 'SCREAMING_SNAKE_CASE'],
    [['A', 'A'], 'Duplicate error code'],
  ])('refuses %j', (codes, message) => {
    expect(() => defineErrorCodes(codes)).toThrow(message);
  });
});
