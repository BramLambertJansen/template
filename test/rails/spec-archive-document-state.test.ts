import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decideTransition, documentInfo, documentKind, isArchive } from '../../rails/hooks/lib/document-state.mjs';
import { specs } from '../../scripts/kit/facts-sections.mjs';
import { measurements } from '../../scripts/kit/reading-path.mjs';

// docs/specs/specarchief-en-bouwvorm.md (ADR 0080), the pure parts: the spec archive in `documentKind`/`isArchive`
// (AC-1), facts and reading-path without archive (AC-6), the digest without marker and the transitions of a built spec
// (AC-7, AC-12), and one form `gebouwd # #<PR>` (AC-13).
const SHA = 'a'.repeat(40);
const SPEC = 'docs/specs/demo.md';

/** A built spec with AC-1 and, optionally, extra AC lines. */
function spec(status: string, extra: string[] = []): string {
  return [
    '---',
    `status: ${status}`,
    'namespace: demo',
    '---',
    '',
    '# Demo',
    '',
    '## Hergebruik en UX',
    '',
    'Existing kit.',
    '',
    '## Acceptatiecriteria',
    '',
    '- **demo/AC-1** — Given something, then something.',
    ...extra,
    '',
  ].join('\n');
}

const NEW_MARKED = '- **demo/AC-2** (nog niet gebouwd) — Given more, then more.';
const NEW_BARE = '- **demo/AC-2** — Given more, then more.';

describe('specarchief-en-bouwvorm/AC-1: documentKind and isArchive know docs/specs/archief/', () => {
  test('specarchief-en-bouwvorm/AC-1 docs/specs/archief/a.md is a spec in the archive', () => {
    expect([documentKind('docs/specs/archief/a.md'), isArchive('docs/specs/archief/a.md')]).toStrictEqual([
      'spec',
      true,
    ]);
  });

  test.each(['docs/specs/archief/_a.md', 'docs/specs/archief/x/a.md'])(
    'specarchief-en-bouwvorm/AC-1 %s is no spec and no archive',
    (path) => {
      expect([documentKind(path), isArchive(path)]).toStrictEqual([null, false]);
    },
  );

  test.each(['docs/specs/a.md', 'docs/template/specs/a.md'])(
    'specarchief-en-bouwvorm/AC-1 %s is a spec, but not in the archive',
    (path) => {
      expect([documentKind(path), isArchive(path)]).toStrictEqual(['spec', false]);
    },
  );
});

describe('specarchief-en-bouwvorm/AC-6: facts and reading-path do not count the archive (guarded against regression)', () => {
  const FILES: Record<string, string> = {
    'docs/specs/a.md': spec('goedgekeurd'),
    'docs/specs/archief/b.md': spec('vervallen'),
    'docs/specs/archief/x/c.md': spec('vervallen'),
  };
  const DIRS: Record<string, string[]> = {
    'docs/specs': ['a.md', 'archief'],
    'docs/specs/archief': ['b.md', 'x'],
    'docs/specs/archief/x': ['c.md'],
  };
  const reader = { read: (path: string) => FILES[path] ?? null, list: (map: string) => DIRS[map] ?? [] };

  test('specarchief-en-bouwvorm/AC-6 facts.mjs specs names only docs/specs/a.md', () => {
    // CHANGED (gebouwd-zonder-nummer/AC-16, ADR 0104): `feiten specs` also shows the derived state and the AC counts.
    expect(specs(reader)).toStrictEqual([{ spec: 'a.md', status: 'goedgekeurd', stand: 'niet', built: 0, living: 1 }]);
  });

  test('specarchief-en-bouwvorm/AC-6 pnpm reading-path counts one spec, also with a nested directory in the archive', () => {
    const measurement = measurements(Object.keys(FILES), (path: string) => FILES[path] ?? null).specs;
    expect([measurement?.count, measurement?.largest.map(({ name }) => name)]).toStrictEqual([1, ['docs/specs/a.md']]);
  });
});

describe('specarchief-en-bouwvorm/AC-7: a living spec and the marker (nog niet gebouwd)', () => {
  test('specarchief-en-bouwvorm/AC-7 the digest counts without the marker: only removing it is no content change', () => {
    const withIt = documentInfo(SPEC, spec('gebouwd # #120', [NEW_MARKED]));
    const without = documentInfo(SPEC, spec('gebouwd # #120', [NEW_BARE]));
    expect(withIt?.digest).toBe(without?.digest);
  });

  test('specarchief-en-bouwvorm/AC-7 gebouwd to gebouwd with the same reference and new content is a decision', () => {
    const result = decideTransition(SPEC, spec('gebouwd # #120'), spec('gebouwd # #120', [NEW_MARKED]));
    expect(result.result).toBe('besluit');
  });

  // CHANGED (gebouwd-zonder-nummer/AC-20, AC text holds, ADR 0104): `decideTransition` no longer knows an outcome `gebouwd`; marker
  // removed with another PR number in the status line (comment) and equal content is a free change.
  test('specarchief-en-bouwvorm/AC-7 marker removed with gebouwd # #<this PR>: vrij (no build evidence any more)', () => {
    const result = decideTransition(SPEC, spec('gebouwd # #120', [NEW_MARKED]), spec('gebouwd # #130', [NEW_BARE]));
    expect(result.result).toBe('vrij');
  });
});

describe('specarchief-en-bouwvorm/AC-12: removing the SHA from a gebouwd line', () => {
  test('specarchief-en-bouwvorm/AC-12 only ; gevalideerd: <sha> removed with equal content: vrij', () => {
    expect(decideTransition(SPEC, spec(`gebouwd # #130; gevalideerd: ${SHA}`), spec('gebouwd # #130')).result).toBe(
      'vrij',
    );
  });

  // CHANGED (gebouwd-zonder-nummer/AC-9, ADR 0095): the number is a comment; another number with equal content is free.
  test('specarchief-en-bouwvorm/AC-12 another PR number with equal content: vrij', () => {
    expect(decideTransition(SPEC, spec(`gebouwd # #130; gevalideerd: ${SHA}`), spec('gebouwd # #131')).result).toBe(
      'vrij',
    );
  });

  // CHANGED (gebouwd-zonder-nummer/AC-9, ADR 0095): new content without a removed marker is a decision, not build
  // evidence.
  test('specarchief-en-bouwvorm/AC-12 SHA removed and content changed: besluit', () => {
    const after = spec('gebouwd # #130', ['- **demo/AC-2** — Other text.']);
    expect(decideTransition(SPEC, spec(`gebouwd # #130; gevalideerd: ${SHA}`), after).result).toBe('besluit');
  });
});

describe('specarchief-en-bouwvorm/AC-13: one form gebouwd # #<PR>', () => {
  // CHANGED (spec gebouwd-zonder-nummer, ADR 0095): the cases of `changeStatus` are gone with `pnpm docs:status`.
  test('specarchief-en-bouwvorm/AC-13 no spec in docs/specs/ has gevalideerd: in the status line', () => {
    const withSha = readdirSync('docs/specs')
      .filter((name) => name.endsWith('.md') && !name.startsWith('_'))
      .filter((name) => /^status:.*gevalideerd:/m.test(readFileSync(`docs/specs/${name}`, 'utf8')));
    expect(withSha).toStrictEqual([]);
  });
});
