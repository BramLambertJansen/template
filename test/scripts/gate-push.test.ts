import { describe, expect, test } from 'vitest';
import { commando, namenUitDiff, plan } from '../../scripts/kit/gate-push.mjs';

// gate:push (pre-push, R-CI-04): the slow fast gates scoped to the changed files, the rest as in gate:fast, and the whole
// gate:fast when a change steers every check.
describe('gate:push plan', () => {
  test('a source and a doc change: format both, lint only the source', () => {
    expect(plan(['src/api/server.ts', 'docs/gouden-pad.md'])).toStrictEqual({
      volledig: false,
      format: ['src/api/server.ts', 'docs/gouden-pad.md'],
      lint: ['src/api/server.ts'],
    });
  });

  test.each([
    'package.json',
    'pnpm-lock.yaml',
    'eslint.config.js',
    'eslint-suppressions.json',
    'vitest.config.ts',
    'tsconfig.web.json',
    'rails/eslint/klassen-kit.mjs',
    'test/setup/vermogen.ts',
    'test/support/absence.ts',
    'scripts/kit/gates.mjs',
    'lefthook.yml',
    '.claude/settings.json',
    '.claude/skills/opleveren/SKILL.md',
    '.github/workflows/ci.yml',
    'scripts/kit/format-check.mjs',
    'scripts/kit/basis.mjs',
    '.editorconfig',
  ])('%s steers every check: the whole gate:fast', (pad) => {
    expect(plan(['src/api/server.ts', pad])).toMatchObject({ volledig: true });
  });

  test('NUL-delimited git output keeps a path with a non-ASCII character, a tab or a quote as it is', () => {
    expect(namenUitDiff('src/café.ts\0docs/a\tb.md\0docs/"q".md\0')).toStrictEqual([
      'src/café.ts',
      'docs/a\tb.md',
      'docs/"q".md',
    ]);
  });

  test('more than 500 changed files: the whole gate:fast', () => {
    const veel = Array.from({ length: 501 }, (_, i) => `docs/x${String(i)}.md`);

    expect(plan(veel)).toMatchObject({ volledig: true });
  });

  test('nothing changed: a scoped run with no files', () => {
    expect(plan([])).toStrictEqual({ volledig: false, format: [], lint: [] });
  });
});

describe('gate:push commands', () => {
  const bestanden = { format: ['a.md', 'b.ts'], lint: ['b.ts'] };

  test('format:check and lint get only the changed files', () => {
    expect(commando('format:check', bestanden, 'abc')?.args.slice(-3)).toStrictEqual(['--', 'a.md', 'b.ts']);
    expect(commando('lint', bestanden, 'abc')?.args.slice(-2)).toStrictEqual(['--', 'b.ts']);
  });

  test('test:unit runs the tests that the changes touch, against the base', () => {
    expect(commando('test:unit', bestanden, 'abc')?.args).toEqual(
      expect.arrayContaining(['vitest', '--changed', 'abc', '--passWithNoTests']),
    );
  });

  test('a gate without files is skipped (null); the other fast gates run as in gate:fast', () => {
    expect(commando('lint', { format: ['a.md'], lint: [] }, 'abc')).toBeNull();
    expect(commando('ratchet', bestanden, 'abc')).toStrictEqual({ command: 'pnpm', args: ['ratchet'] });
  });
});
