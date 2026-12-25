import { describe, expect, test, vi } from 'vitest';
import { maxCursorLength } from './cursor.ts';
import { MAX_CURSOR_LENGTH } from './limits.ts';
import { defineListSearch } from './list-search.ts';

// Spec lijstpagina/AC-13: exactly equal to MAX_CURSOR_LENGTH does not throw. The real limit (4096) cannot hit that:
// maxCursorLength gives for n parts a byte count ≡ 3n+1 (mod 6), and 4096 asks for exactly 3072 bytes (≡ 0 mod 6).
// Hence a limit here that maxCursorLength does hit exactly; the test looks up the matching declaration itself.
vi.mock('./limits.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./limits.ts')>()),
  MAX_CURSOR_LENGTH: 4090,
}));

function exactDeclaration(sort: string): number | undefined {
  for (let length = 0; maxCursorLength([sort.length, length]) <= MAX_CURSOR_LENGTH; length += 1) {
    if (maxCursorLength([sort.length, length]) === MAX_CURSOR_LENGTH) return length;
  }
  return undefined;
}

describe('exactly on the limit (lijstpagina/AC-13)', () => {
  const sort = 'nieuwste';
  const exact = exactDeclaration(sort);

  test('there is a declaration that comes to exactly MAX_CURSOR_LENGTH', () => {
    expect(exact).toBeDefined();
  });

  test('exactly equal to MAX_CURSOR_LENGTH does not throw; one unit more does', () => {
    const length = exact ?? 0;

    expect(maxCursorLength([sort.length, length + 1])).toBeGreaterThan(MAX_CURSOR_LENGTH);
    expect(() =>
      defineListSearch({ sorts: ['nieuwste'], filters: {}, cursorKeys: { nieuwste: [length] } }),
    ).not.toThrow();
    expect(() =>
      defineListSearch({ sorts: ['nieuwste'], filters: {}, cursorKeys: { nieuwste: [length + 1] } }),
    ).toThrow(/nieuwste/);
  });
});
