import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

// The TOTP claim skips an internal call (auth.api.verifyTOTP without an HTTP request) (ADR 0075, spec inloggat-dichten
// OV-3). That is allowed only because the only such caller is the local dev login. This test fails as soon as a call of
// verifyTOTP is added outside src/core/api/dev/, so that it does not run without a claim unnoticed.
const ROOT = path.resolve(import.meta.dirname, '../../..');
const SCRIPTS = path.resolve(ROOT, '../scripts');
// Call, call via a string index and destructuring (`{ verifyTOTP }`, `verifyTOTP:`); not a bare mention in a comment.
const CALL = /\.verifyTOTP\s*\(|\[\s*['"`]verifyTOTP['"`]\s*\]|\bverifyTOTP\s*[,}:]/;
const ALLOWED = new Set(['core/api/dev/login-as.ts']);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(tsx?|m?js)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

describe('interne aanroepers van verifyTOTP', () => {
  test('alleen de dev-login roept auth.api.verifyTOTP aan', () => {
    const callers = [...sourceFiles(ROOT), ...sourceFiles(SCRIPTS)]
      .filter((file) => CALL.test(readFileSync(file, 'utf8')))
      .map((file) => path.relative(ROOT, file).split(path.sep).join('/'));

    expect(callers.filter((file) => !ALLOWED.has(file))).toStrictEqual([]);
    expect(callers).toContain('core/api/dev/login-as.ts');
  });
});
