import { spawnSync } from 'node:child_process';
import { describe, expect, test } from 'vitest';
import { OLD_CRITICAL, derived, pathLevel } from '../../rails/hooks/lib/path-table.mjs';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
import { OLD, REPO, fresh, newPaths, repo } from './path-table-kit.ts';

async function messages(paden: Record<string, unknown>): Promise<string[]> {
  return (await docsViolations(repo({ gatesText: JSON.stringify(fresh(paden)) }))).map((v) => v.message);
}

describe('padtabel/AC-1 the strictest wins, per column, in any order', () => {
  test.each([
    ['src/** first', { 'src/**': { besluit: 'agent' }, 'src/core/**': { schrijven: 'gate' } }],
    ['src/core/** first', { 'src/core/**': { schrijven: 'gate' }, 'src/**': { besluit: 'agent' } }],
  ])('%s: src/core/x.ts gets schrijven gate and besluit eigenaar (padtabel/AC-1)', (_name, paden) => {
    expect(pathLevel('src/core/x.ts', { paden })).toMatchObject({ schrijven: 'gate', besluit: 'eigenaar' });
  });

  test('src/web/x.ts falls only under src/**: vrij and agent (padtabel/AC-1)', () => {
    const paden = { 'src/core/**': { schrijven: 'gate' }, 'src/**': { besluit: 'agent' } };
    expect(pathLevel('src/web/x.ts', { paden })).toMatchObject({ schrijven: 'vrij', besluit: 'agent' });
  });
});

describe('padtabel/AC-4 an unreadable row counts as strict, an empty row as vrij/eigenaar', () => {
  test.each([
    ['unknown column', { schrijven: 'gate', kleur: 'red' }, 'unknown key kleur'],
    ['unknown value', { schrijven: 'strict' }, 'unknown value strict'],
  ])('%s: pathLevel altijdVragen/besluit-pr and check-docs red (padtabel/AC-4)', async (_name, row, text) => {
    const paden = { ...newPaths(), 'extra/**': row };
    expect(pathLevel('extra/x.ts', { paden })).toMatchObject({ schrijven: 'altijdVragen', besluit: 'besluit-pr' });
    expect(await messages(paden)).toContain(`.claude/gates.json: paden.extra/**: ${text}`);
  });

  test('a row that is not an object counts as altijdVragen/besluit-pr when read (padtabel/AC-4)', () => {
    expect(pathLevel('extra/x.ts', { paden: { 'extra/**': 'gate' } })).toMatchObject({
      schrijven: 'altijdVragen',
      besluit: 'besluit-pr',
    });
  });

  test('{}: pathLevel vrij/eigenaar and check-docs red with "row without a column" (padtabel/AC-4)', async () => {
    const paden = { ...newPaths(), 'extra/**': {} };
    expect(pathLevel('extra/x.ts', { paden })).toMatchObject({ schrijven: 'vrij', besluit: 'eigenaar' });
    expect(await messages(paden)).toContain('.claude/gates.json: paden.extra/**: row without a column');
  });

  test('paden not an object: the reader throws (padtabel/AC-4)', () => {
    expect(() => derived({ ...fresh(), paden: ['src/**'] })).toThrow();
  });
});

describe('padtabel/AC-6 the old shape of 30cc352 yields exactly the lists of 30cc352', () => {
  test('old shape without voorReview and altijdVragen: missing stays missing (padtabel/AC-6)', () => {
    const bare = Object.fromEntries(
      Object.entries(OLD.raw).filter(([key]) => key !== 'voorReview' && key !== 'altijdVragen'),
    );
    const lists = derived(bare);
    expect(lists.voorReview).toBeUndefined();
    expect(lists.altijdVragen).toBeUndefined();
    expect(lists.kritiek).toEqual([...OLD.kritiek, ...OLD.gates]);
  });
});

describe('padtabel/AC-12 KRITIEK is only left frozen in path-table.mjs', () => {
  test('OLD_CRITICAL equals the fixture of 30cc352 (padtabel/AC-12)', () => {
    expect(OLD_CRITICAL).toEqual(OLD.kritiek);
  });

  test('only path-table.mjs defines OLD_CRITICAL, outside tests and docs (padtabel/AC-12)', () => {
    // Untracked files too, so the test already counts in the worktree of the build PR; no match is exit 1, no error.
    const definitions = spawnSync(
      'git',
      ['grep', '--untracked', '-l', '-E', 'OLD_CRITICAL\\s*=', '--', '*.mjs', '*.ts', '*.js'],
      { cwd: REPO, encoding: 'utf8' },
    )
      .stdout.split('\n')
      .filter((file) => file !== '' && !file.startsWith('test/') && !/\.(?:test|spec)\./.test(file));
    expect(definitions).toEqual(['rails/hooks/lib/path-table.mjs']);
  });
});
