import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

// Spec test-password-hashing, AC-7: production code (src/ outside test files and auth/testing.ts itself, scripts/, deploy/)
// does not mention `testPasswordHashing` and does not import auth/testing.ts. dependency-cruiser does not cover scripts/ and
// deploy/; this is the second layer (spec, Werking 5b). The check works on source text, so a comment or string counts too.
const TESTING_FILE = 'src/core/api/auth/testing.ts';
const CODE_FILE = /\.(?:[cm]?[jt]s|tsx|jsx)$/;
const TEST_FILE = /\.test\.tsx?$/;
const IMPORT_OF_TESTING = /(?:from\s*|import\s*\(?\s*|require\(\s*)['"][^'"]*auth\/testing(?:\.[cm]?[jt]s)?['"]/;
const SIBLING_IMPORT = /(?:from\s*|import\s*\(?\s*|require\(\s*)['"]\.\/testing(?:\.[cm]?[jt]s)?['"]/;

function inScope(file: string): boolean {
  return CODE_FILE.test(file) && !TEST_FILE.test(file) && file !== TESTING_FILE;
}

// The violations in one file: the name of the value, or an import of auth/testing.ts (also the sibling import inside auth/).
function violationsIn(file: string, text: string): string[] {
  if (!inScope(file)) return [];
  const found: string[] = [];
  if (text.includes('testPasswordHashing')) found.push('mentions testPasswordHashing');
  if (IMPORT_OF_TESTING.test(text)) found.push('imports auth/testing.ts');
  if (file.startsWith('src/core/api/auth/') && SIBLING_IMPORT.test(text)) found.push('imports ./testing.ts');
  return found;
}

function trackedFiles(): string[] {
  const out = execFileSync('git', ['ls-files', '--', 'src', 'scripts', 'deploy'], { encoding: 'utf8' });
  return out.split('\n').filter((file) => file !== '' && existsSync(file));
}

describe('test-password-hashing/AC-7: testPasswordHashing only in test code', () => {
  test('test-password-hashing/AC-7: a fixture line that mentions the value or imports auth/testing.ts is reported', () => {
    expect(
      violationsIn('src/api/x.ts', "import { testPasswordHashing } from '../core/api/auth/testing.ts';"),
    ).toStrictEqual(['mentions testPasswordHashing', 'imports auth/testing.ts']);
    expect(violationsIn('scripts/seed.mjs', 'createAuth({ passwordHashing: testPasswordHashing });')).toStrictEqual([
      'mentions testPasswordHashing',
    ]);
    expect(violationsIn('deploy/vercel/api.ts', "await import('../../src/core/api/auth/testing');")).toStrictEqual([
      'imports auth/testing.ts',
    ]);
    expect(violationsIn('src/core/api/auth/index.ts', "export * from './testing.ts';")).toStrictEqual([
      'imports ./testing.ts',
    ]);
  });

  test('test-password-hashing/AC-7: test files and auth/testing.ts itself are excluded, the type TestPasswordHashing is no violation', () => {
    const line = "import { testPasswordHashing } from './testing.ts';";

    expect(violationsIn('src/core/api/auth/testing.test.ts', line)).toStrictEqual([]);
    expect(violationsIn('src/web/x.test.tsx', line)).toStrictEqual([]);
    expect(violationsIn('src/core/api/auth/testing.ts', 'export const testPasswordHashing = 1;')).toStrictEqual([]);
    expect(
      violationsIn('src/core/api/auth/options.ts', "import type { TestPasswordHashing } from './password-hashing.ts';"),
    ).toStrictEqual([]);
  });

  test('test-password-hashing/AC-7: the exclusion points at an existing file and the real source tree is clean', () => {
    expect(existsSync(TESTING_FILE)).toBe(true);
    const files = trackedFiles().filter(inScope);
    expect(files.length).toBeGreaterThan(50);

    const reported = files.flatMap((file) =>
      violationsIn(file, readFileSync(file, 'utf8')).map((violation) => `${file}: ${violation}`),
    );

    expect(reported).toStrictEqual([]);
  });
});
