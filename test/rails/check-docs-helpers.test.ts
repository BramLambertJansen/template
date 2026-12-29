import { describe, expect, test } from 'vitest';
import { targetPath, looksLikePath, packageScripts, pathExists, SPEC_STATUS } from '../../scripts/kit/check-docs.mjs';

// docs/template/specs/roadmap-removed.md (AC-4): the helpers of check-docs.mjs. These cases stood in the last describe
// of test/rails/check-roadmap.test.ts, which goes with the roadmap gate; the inputs and results are unchanged.
describe('roadmap-removed/AC-4: the helper functions of check-docs.mjs', () => {
  test.each([
    ['#core/api/db/', 'src/core/api/db'],
    ['#shared/limits.ts', 'src/shared/limits.ts'],
    ['scripts/kit/templates/', 'scripts/kit/templates'],
    ['mise.toml', 'mise.toml'],
  ])('roadmap-removed/AC-4 targetPath(%s) is %s', (input, expected) => {
    expect(targetPath(input)).toBe(expected);
  });

  test('roadmap-removed/AC-4 looksLikePath and pathExists work as in check-docs', () => {
    expect(looksLikePath('db/tests/rls.sql')).toBe(true);
    expect(looksLikePath('/design-system')).toBe(false);
    expect(looksLikePath('eslint.config.*')).toBe(false);
    expect(pathExists('mise.toml', ['mise.toml'])).toBe(true);
    expect(pathExists('weg.ts', ['src/a.ts'])).toBe(false);
  });

  test('roadmap-removed/AC-4 packageScripts yields the scripts and throws on invalid JSON', () => {
    expect(packageScripts('{"scripts":{"a":"b"}}')).toStrictEqual({ a: 'b' });
    expect(() => packageScripts('not json')).toThrow();
  });

  test('roadmap-removed/AC-4 SPEC_STATUS reads the status and ignores the comment after it', () => {
    expect(SPEC_STATUS).toBeInstanceOf(RegExp);
    expect(SPEC_STATUS.exec('---\nstatus: gebouwd # gebouwd in PR #51\n---\n')?.[1]).toBe('gebouwd');
  });
});
