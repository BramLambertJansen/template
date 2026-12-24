import { describe, expect, test } from 'vitest';
import { driftWaarschuwing } from '../../scripts/kit/check-docs-drift.mjs';
import { docsDrift, postEdit, stop } from '../../rails/hooks/lib/werkstraat.mjs';

// Developer conveniences 3 and 4: the Stop hook reminds of docs drift once (same rule as check:docs-drift), and an
// edited migration gets the hint for `pnpm db:generate` as context, without running anything itself.
const ROOT = '/repo';

function fakeDeps(options: { failing?: readonly string[]; changed?: readonly string[] } = {}) {
  const calls: string[] = [];
  return {
    calls,
    deps: {
      run: (command: string, args: readonly string[]) => {
        const line = [command, ...args].join(' ');
        calls.push(line);
        const failed = (options.failing ?? []).some((part) => line.includes(part));
        return { code: failed ? 1 : 0, output: failed ? `error in ${line}` : '' };
      },
      changed: () => [...(options.changed ?? [])],
      read: () => null,
    },
  };
}

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

function blocked(result: { stdout?: string }): string | null {
  if (result.stdout === undefined) return null;
  const parsed: unknown = JSON.parse(result.stdout);
  return isRecord(parsed) && parsed['decision'] === 'block' && typeof parsed['reason'] === 'string'
    ? parsed['reason']
    : null;
}

const GEVALLEN: readonly (readonly string[])[] = [
  ['src/a.ts'],
  ['src/a.ts', 'docs/b.md'],
  ['src/a.ts', 'CHANGELOG.md'],
  ['src/a.test.ts'],
  ['src/web/x.spec.tsx'],
  ['src/web/routeTree.gen.ts'],
  ['src/api/db/schema.ts'],
  ['src/core/api/db/schema.ts'],
  ['scripts/x.mjs'],
  ['src/a.css'],
  [],
];

describe('docsDrift', () => {
  test('src/ without docs: text names docs-drift and docs/ or CHANGELOG.md', () => {
    const tekst = docsDrift(['src/a.ts']);

    expect(tekst).toContain('docs-drift');
    expect(tekst).toContain('docs/ or CHANGELOG.md');
  });

  test.each(
    [
      ['src/a.ts', 'docs/b.md'],
      ['src/a.ts', 'CHANGELOG.md'],
      ['src/a.test.ts'],
      ['src/web/x.spec.tsx'],
      ['src/web/routeTree.gen.ts'],
      ['src/api/db/schema.ts'],
      ['src/core/api/db/schema.ts'],
      ['scripts/x.mjs'],
      [],
    ].map((files) => ({ files })),
  )('no drift: $files', ({ files }) => {
    expect(docsDrift(files)).toBeNull();
  });

  test.each(GEVALLEN.map((files) => [files]))('same rule as check:docs-drift: %j', (files) => {
    expect(docsDrift(files) === null).toBe(driftWaarschuwing(files) === null);
  });

  test.each([[['src/a.ts']], [['src/a.ts', 'src/b.ts']]])(
    'same line as check:docs-drift, not only the same rule: %j',
    (files) => {
      expect(docsDrift(files)).toBe(`docs-drift: ${driftWaarschuwing(files) ?? ''}`);
    },
  );
});

describe('stop: docs-drift', () => {
  test('checks green and drift: blocks with the reminder, stopping again is allowed', () => {
    const { deps } = fakeDeps({ changed: ['src/a.ts'] });
    const reason = blocked(stop({ stop_hook_active: false }, deps));

    expect(reason).toContain('docs-drift');
    expect(reason).toContain('stop again');
    expect(reason).not.toContain('✗');
  });

  test('checks red and drift: one report with the red check and docs-drift', () => {
    const { deps } = fakeDeps({ changed: ['src/a.ts'], failing: ['tsc'] });
    const reason = blocked(stop({}, deps));

    expect(reason).toContain('✗ typecheck');
    expect(reason).toContain('docs-drift');
  });

  test('no drift (docs changed along): green stays nothing', () => {
    const { deps, calls } = fakeDeps({ changed: ['src/a.ts', 'docs/b.md'] });

    expect(stop({}, deps)).toStrictEqual({});
    expect(calls).toHaveLength(3);
  });

  test('stop_hook_active: no second reminder and nothing runs', () => {
    const { deps, calls } = fakeDeps({ changed: ['src/a.ts'] });

    expect([stop({ stop_hook_active: true }, deps), calls]).toStrictEqual([{}, []]);
  });

  test('only non-code under src/: behavior as now (nothing)', () => {
    const { deps, calls } = fakeDeps({ changed: ['src/a.css'] });

    expect([stop({}, deps), calls]).toStrictEqual([{}, []]);
  });
});

describe('post-edit: migration', () => {
  const edit = (file: string) => ({ tool_name: 'Write', tool_input: { file_path: file } });

  test('new migration: context with pnpm db:generate and the snapshot, without a command or exit 2', () => {
    const { deps, calls } = fakeDeps();
    const result = postEdit(edit(`${ROOT}/db/migrations/20261028120000_tabel.sql`), { root: ROOT, deps });

    expect(calls).toStrictEqual([]);
    expect(result.exit).toBeUndefined();
    expect(result.stderr).toBeUndefined();
    const parsed: unknown = JSON.parse(result.stdout ?? 'null');
    const specifiek = isRecord(parsed) ? parsed['hookSpecificOutput'] : undefined;
    expect(isRecord(specifiek) ? specifiek['hookEventName'] : undefined).toBe('PostToolUse');
    const context = isRecord(specifiek) ? specifiek['additionalContext'] : undefined;
    expect(typeof context).toBe('string');
    expect(context).toContain('pnpm db:generate');
    expect(context).toContain('db/schema.snapshot.sql');
  });

  test.each([`${ROOT}/db/tests/x.sql`, `${ROOT}/db/migrations/sub/x.sql`, '/elders/db/migrations/x.sql'])(
    'other sql (%s): nothing',
    (file) => {
      const { deps, calls } = fakeDeps();

      expect([postEdit(edit(file), { root: ROOT, deps }), calls]).toStrictEqual([{}, []]);
    },
  );
});
