import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';

// security/AC-14 (spec security-suite, ADR 0103 point 2): the suite in test/security/ runs against the real local
// stack, without a mocked API or database and without `skip` or `todo`. That the suite runs under gate:slow is process
// evidence and no longer a criterion. Only a spy on console (silent log lines) stays allowed: it is no mock of API or
// database.
const MAP = 'test/security';

function files(map: string): string[] {
  return readdirSync(map, { withFileTypes: true }).flatMap((entry) => {
    const filePath = path.join(map, entry.name);
    if (entry.isDirectory()) return files(filePath);
    return /\.tsx?$/.test(entry.name) ? [filePath] : [];
  });
}

const SKIP =
  /\b\w*(?:test|it|describe|Test)(?:\.(?:concurrent|sequential|each\([^)]*\)))*\.(?:skip|todo|skipIf|runIf)\b|\bx(?:it|test|describe)\(|\{\s*skip:\s*true|\b(?:ctx|context|t)\.skip\(/;
const MOCK = /\bvi\.(?:mock|doMock|stubGlobal)\(|\bvi\.spyOn\((?!console\b)|\bmsw\b|\bnock\(/;

describe('security/AC-14: the security suite is real', () => {
  const list = files(MAP);

  test('the suite consists of test files', () => {
    expect(list.some((filePath) => filePath.endsWith('.int.test.ts'))).toBe(true);
  });

  test.each(list)('%s: no skip or todo', (filePath) => {
    expectAbsent(readFileSync(filePath, 'utf8'), SKIP, {
      recognizes: [
        "test.skip('x', () => {})",
        "it.todo('x')",
        "describe.skip('x', () => {})",
        "test.skipIf(true)('x', () => {})",
        "test.each([1]).skip('x', () => {})",
        "test.concurrent.skip('x', () => {})",
        "dbTest.skip('x', () => {})",
        "test('x', { skip: true }, () => {})",
        'ctx.skip()',
        "xit('x', () => {})",
      ],
      allows: ["test('skipping as text', () => {})", 'const skip = 1;', "test('x', { timeout: 5 }, () => {})"],
    });
  });

  test.each(list)('%s: no mocked API or database', (filePath) => {
    expectAbsent(readFileSync(filePath, 'utf8'), MOCK, {
      recognizes: [
        "vi.mock('../../src/core/api/db/index.ts')",
        "vi.doMock('pg')",
        "vi.stubGlobal('fetch', f)",
        "vi.spyOn(db, 'withUser')",
      ],
      allows: ["vi.spyOn(console, 'error').mockImplementation(() => undefined)"],
    });
  });
});
