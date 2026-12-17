import { describe, expect, test } from 'vitest';
import { conceptOf } from '../../rails/hooks/lib/bilingual.mjs';
import { MEMORY_ENV_PAIR } from '../../scripts/kit/geheugen.mjs';

// Split inventory (docs/plans/backlog/split-inventory.md, S4): scripts/kit/geheugen.mjs holds the memoryEnv pair fixed and
// imports no factory code (test/scripts/starter-manifest.test.ts guards that). This factory test keeps the pair equal to
// the concept of the shared word table. The override semantics (empty value, both names set) are pinned by AC-44 in
// test/scripts/expand-kit.test.ts.

describe('geheugen: the fixed pair equals the shared word table', () => {
  test('the pair equals the memoryEnv concept of the table', () => {
    expect([...MEMORY_ENV_PAIR]).toStrictEqual([...(conceptOf('memoryEnv').pairs[0] ?? [])]);
    expect(conceptOf('memoryEnv').pairs).toHaveLength(1);
  });
});
