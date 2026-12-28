import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { minimumRoute } from '../../scripts/kit/route.mjs';

// Spec minimum-route/AC-6 and AC-7: the rules per path and the judge lines, on the real path table and floor list;
// a made-up table where a row has no real example.
const ROOT = path.join(import.meta.dirname, '../..');
const json = (file: string): unknown => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
const TABLE = json('.claude/gates.json');
const FLOOR = json('.kit/floor.json');

const UNKNOWN = 'unknown path (no row in the path table)';

const change = (file: string, inBase = true) => ({ path: file, inBase });
const minimum = (files: readonly string[], table: unknown = TABLE) =>
  minimumRoute(
    files.map((file) => change(file)),
    { table, floor: FLOOR },
  );

/** A made-up path table with the keys the rules read. */
const made = (paden: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  paden,
  testpaden: ['**/*.test.*'],
  migraties: ['db/migrations/**'],
  schrijfrecht: { architect: ['docs/specs/**', 'docs/adr/**'] },
  ...extra,
});

describe('minimum-route/AC-6: the rules per path', () => {
  test.each([
    ['a floor file of the list', 'test/auth/auth.int.test.ts', 'ultra', 'floor file'],
    ['an own floor file', 'scripts/kit/route.mjs', 'ultra', 'floor file'],
    [
      'a floor file with besluit-pr',
      'scripts/kit/pr-merge.mjs',
      'ultra',
      'floor file, decision besluit-pr (scripts/kit/pr-merge.mjs)',
    ],
    ['a git hook file', 'lefthook.yml', 'ultra', 'git hooks'],
    ['the local git hook file', 'lefthook-local.yml', 'ultra', 'git hooks'],
    [
      'write altijdVragen with besluit-pr',
      'package.json',
      'ultra',
      'write altijdVragen (package.json), decision besluit-pr (package.json)',
    ],
    ['decision besluit-pr', 'src/core/api/db/with-user.ts', 'ultra', 'decision besluit-pr (src/core/api/db/**)'],
    ['write voorReview', 'CLAUDE.md', 'full', 'write voorReview (CLAUDE.md)'],
    ['a spec', 'docs/specs/a.md', 'full', 'spec or ADR (docs/specs/**)'],
    ['a template ADR alone', 'docs/template/adr/0001-a.md', 'full', 'spec or ADR (docs/template/adr/**)'],
    ['an unknown path', 'README.md', 'full', UNKNOWN],
  ])('minimum-route/AC-6: %s: %s is %s', (...[, file, route, reason]) => {
    const result = minimum([file]);

    expect(result.route).toBe(route);
    expect(result.raises).toStrictEqual([{ path: file, route, reason }]);
  });

  test('minimum-route/AC-6: write altijdVragen alone, and the matching globs joined (made-up table)', () => {
    const always = minimum(['a.txt'], made({ 'a.txt': { schrijven: 'altijdVragen' } }));
    const both = minimum(
      ['a/b.x'],
      made({ 'a/**': { schrijven: 'voorReview' }, 'a/*.x': { schrijven: 'voorReview' } }),
    );

    expect(always.raises).toStrictEqual([{ path: 'a.txt', route: 'ultra', reason: 'write altijdVragen (a.txt)' }]);
    expect(both.raises).toStrictEqual([{ path: 'a/b.x', route: 'full', reason: 'write voorReview (a/**, a/*.x)' }]);
  });

  test('minimum-route/AC-6: a migration in the base is ultra, a new one full', () => {
    const lists = { table: TABLE, floor: FLOOR };
    const file = 'db/migrations/20260101000000_a.sql';

    const existing = minimumRoute([change(file, true)], lists);
    const added = minimumRoute([change(file, false)], lists);

    expect(existing.raises).toStrictEqual([
      { path: file, route: 'ultra', reason: 'existing migration (db/migrations/**)' },
    ]);
    // The real table has no row for migrations, so both full rules hold and are joined.
    expect(added.raises).toStrictEqual([
      { path: file, route: 'full', reason: `new migration (db/migrations/**), ${UNKNOWN}` },
    ]);
    expect([existing.route, added.route]).toStrictEqual(['ultra', 'full']);
  });

  test.each([
    'src/core/shared/x.ts',
    'src/shared/permissions.ts',
    'src/web/x.tsx',
    'docs/operations/x.md',
    'e2e/x.spec.ts',
  ])('minimum-route/AC-6: %s stays lite, also with write gate or decision eigenaar', (file) => {
    const result = minimum([file]);

    expect(result.route).toBe('lite');
    expect(result.raises).toStrictEqual([]);
  });

  test.each([
    ['starter/AGENTS.md', 'full', 'write voorReview (AGENTS.md)'],
    [
      'starter/.claude/settings.json',
      'ultra',
      'write altijdVragen (.claude/settings.json), decision besluit-pr (.claude/settings.json)',
    ],
    // As given it has no row; the path in an app is lite: the strictest wins.
    ['starter/src/web/x.tsx', 'full', UNKNOWN],
  ])('minimum-route/AC-6: %s weighs as its place in an app or as itself: %s', (file, route, reason) => {
    const result = minimum([file]);

    expect(result.route).toBe(route);
    expect(result.raises).toStrictEqual([{ path: file, route, reason }]);
  });

  test.each([
    [['docs/template/adr/0001-a.md'], 'full'],
    [['docs/template/adr/0001-a.md', 'docs/plans/a.md'], 'full'],
    [['docs/template/adr/0001-a.md', 'src/web/x.tsx'], 'ultra'],
  ])('minimum-route/AC-6: a template ADR in %j is %s', (files, route) => {
    expect(minimum(files).route).toBe(route);
  });

  test('minimum-route/AC-6: the ADR with code is named with its glob, an app ADR also keeps besluit-pr', () => {
    const template = minimum(['docs/template/adr/0001-a.md', 'src/web/x.tsx']);
    const app = minimum(['docs/adr/0001-a.md', 'src/web/x.tsx']);

    expect(template.raises).toContainEqual({
      path: 'docs/template/adr/0001-a.md',
      route: 'ultra',
      reason: 'ADR with code (docs/template/adr/**)',
    });
    expect(app.raises).toContainEqual({
      path: 'docs/adr/0001-a.md',
      route: 'ultra',
      reason: 'decision besluit-pr (docs/adr/**), ADR with code (docs/adr/**)',
    });
  });

  test('minimum-route/AC-6: only an architect glob with the segment adr gives "ADR with code" (made-up table)', () => {
    const table = made({ 'src/**': { besluit: 'agent' } }, { schrijfrecht: { architect: ['docs/adrs/**'] } });

    expect(minimum(['docs/adrs/a.md', 'src/x.ts'], table).route).toBe('full');
    expect(
      minimum(['docs/adr/a.md', 'src/x.ts'], made({ 'src/**': { besluit: 'agent' } })).route,
      'the same list with the segment adr',
    ).toBe('ultra');
  });

  test('minimum-route/AC-6: the highest level over several paths counts', () => {
    const result = minimum(['src/web/x.tsx', 'README.md', 'package.json']);

    expect(result.route).toBe('ultra');
    expect(result.raises.map((raise) => raise.path)).toContain('package.json');
    expect(minimum(['src/web/x.tsx', 'README.md']).route).toBe('full');
  });
});

const RULE = 'ultra when it changes a rule about roles, review or rights';
const CHECK = 'ultra when it weakens a check';
const AUTH = 'ultra when it changes auth, a right or data isolation, not lite when it changes a contract';
const DECISION = 'not lite when it changes a decision or instruction';
const PERMISSIONS = 'src/shared/permissions.ts';
const CAN = 'src/core/shared/can.ts';

describe('minimum-route/AC-7: the judge lines', () => {
  test.each([
    ['.md with voorReview, at full', ['CLAUDE.md'], [{ text: RULE, paths: ['CLAUDE.md'] }]],
    ['.md under starter/', ['starter/AGENTS.md'], [{ text: RULE, paths: ['starter/AGENTS.md'] }]],
    ['other file with voorReview, at full', ['scripts/kit/x.mjs'], [{ text: CHECK, paths: ['scripts/kit/x.mjs'] }]],
    ['permissions.ts at lite', [PERMISSIONS], [{ text: AUTH, paths: [PERMISSIONS] }]],
    ['can.ts at lite', [CAN], [{ text: AUTH, paths: [CAN] }]],
    ['permissions.ts next to a spec', ['docs/specs/a.md', PERMISSIONS], [{ text: AUTH, paths: [PERMISSIONS] }]],
    ['can.ts next to a spec', ['docs/specs/a.md', CAN], [{ text: AUTH, paths: [CAN] }]],
    ['both in one line', [PERMISSIONS, CAN], [{ text: AUTH, paths: [PERMISSIONS, CAN] }]],
    [
      '.md with eigenaar from its own row, at lite',
      ['docs/operations/x.md'],
      [{ text: DECISION, paths: ['docs/operations/x.md'] }],
    ],
  ])('minimum-route/AC-7: %s', (_name, files, judge) => {
    expect(minimum(files).judge).toStrictEqual(judge);
  });

  test.each([
    ['voorReview files at ultra', ['CLAUDE.md', 'scripts/kit/x.mjs', 'package.json']],
    ['permissions.ts at ultra', [PERMISSIONS, 'package.json']],
    ['an own-row .md at full', ['docs/operations/x.md', 'docs/specs/a.md']],
    ['an own-row .md at ultra', ['docs/operations/x.md', 'package.json']],
    ['a .md with eigenaar from the default, at lite', ['docs/nieuwe-app.md']],
    ['a file with decision agent', ['src/web/x.tsx']],
    ['a unit test file', ['src/core/shared/x.test.ts']],
    ['an e2e test file', ['e2e/x.spec.ts']],
    ['a file under test/', ['test/support/x.ts']],
  ])('minimum-route/AC-7: %s gets no judge line', (_name, files) => {
    expect(minimum(files).judge).toStrictEqual([]);
  });
});

describe('minimum-route/AC-9: a path table without a list the rules read', () => {
  test.each(['migraties', 'schrijfrecht', 'testpaden'])('minimum-route/AC-9: without %s it throws', (key) => {
    const table = Object.fromEntries(Object.entries(made({})).filter(([name]) => name !== key));

    expect(() => minimum(['src/a.ts'], made({}))).not.toThrow();
    expect(() => minimum(['src/a.ts'], table)).toThrow(`${key}${key === 'schrijfrecht' ? '.architect' : ''} is not`);
  });
});

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** The real path table without these rows. */
function without(...globs: string[]): unknown {
  if (!isRecord(TABLE) || !isRecord(TABLE['paden'])) throw new Error('the path table has paden');
  const rows = Object.entries(TABLE['paden']).filter(([glob]) => !globs.includes(glob));
  return { ...TABLE, paden: Object.fromEntries(rows) };
}

describe('minimum-route/AC-6: the floor of the path table', () => {
  const GATES = '.claude/gates.json';

  test.each([
    ['its own row is gone', without(GATES)],
    ['its own row is gone and .claude/** is loosened too', without(GATES, '.claude/**')],
  ])('minimum-route/AC-6: %s: still ultra', (_name, table) => {
    const result = minimum([GATES], table);

    expect(result.raises).toStrictEqual([
      { path: GATES, route: 'ultra', reason: `floor of the path table (${GATES})` },
    ]);
  });

  test('minimum-route/AC-6: with write altijdVragen the output does not name the floor of the path table', () => {
    expect(minimum([GATES]).raises[0]?.reason).not.toContain('floor of the path table');
  });
});
