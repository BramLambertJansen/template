import { describe, expect, test } from 'vitest';
import { conceptOf, dutchFlags } from '../../rails/hooks/lib/bilingual.mjs';
import { dutchArgs, ROLLEN_FLAG, SPEC_STATUS_PAIRS } from '../../scripts/kit/new-resource.mjs';

// Split inventory (docs/plans/backlog/split-inventory.md, section 3, S4): scripts/kit/new-resource.mjs holds fixed copies of
// the specStatus pairs and the newResourceFlags pair and imports no factory code (test/scripts/starter-manifest.test.ts
// guards that). This factory test keeps the copies equal to the shared word table and the flag mapping equal to dutchFlags.

describe('new-resource: the fixed copies equal the shared word table', () => {
  test('the spec status pairs equal the specStatus concept', () => {
    expect(SPEC_STATUS_PAIRS.map(([dutch, english]) => [dutch, english])).toStrictEqual(
      conceptOf('specStatus').pairs.map(([dutch, english]) => [dutch, english]),
    );
    expect(conceptOf('specStatus').variants ?? []).toStrictEqual([]);
  });

  test('the flag pair equals the newResourceFlags concept', () => {
    const { pairs, booleans } = conceptOf('newResourceFlags');
    expect([...ROLLEN_FLAG]).toStrictEqual([...(pairs[0] ?? [])]);
    expect(pairs).toHaveLength(1);
    expect(booleans ?? []).toStrictEqual([]);
    expect(conceptOf('newResourceFlags').variants ?? []).toStrictEqual([]);
  });
});

describe('new-resource: dutchArgs behaves as dutchFlags', () => {
  test.each([
    [['invoices', '--roles', 'user,admin']],
    [['invoices', '--roles=user']],
    [['invoices', '--rollen', 'user']],
    [['invoices', '--dry-run', '--', '--roles', 'x']],
    [[]],
  ])('%j maps equally', (argv) => {
    expect(dutchArgs(argv)).toStrictEqual(dutchFlags('new-resource.mjs', argv, ['newResourceFlags']));
  });

  test('both names given throws the same message', () => {
    const argv = ['invoices', '--rollen', 'user', '--roles=admin'];
    expect(() => dutchArgs(argv)).toThrow(/new-resource\.mjs: flag "--rollen" and "--roles" both given/);
    expect(() => dutchFlags('new-resource.mjs', argv, ['newResourceFlags'])).toThrow(
      /new-resource\.mjs: flag "--rollen" and "--roles" both given/,
    );
  });
});
