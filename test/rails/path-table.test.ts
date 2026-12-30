import { describe, expect, test } from 'vitest';
import { derived, pathLevel } from '../../rails/hooks/lib/path-table.mjs';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
import { fresh, newPaths, repo } from './path-table-kit.ts';

async function messages(paths: Record<string, unknown>): Promise<string[]> {
  return (await docsViolations(repo({ gatesText: JSON.stringify(fresh(paths)) }))).map((v) => v.message);
}

describe('padtabel/AC-1 the strictest wins, per column, in any order', () => {
  test.each([
    ['src/** first', { 'src/**': { decision: 'agent' }, 'src/core/**': { write: 'gate' } }],
    ['src/core/** first', { 'src/core/**': { write: 'gate' }, 'src/**': { decision: 'agent' } }],
  ])('%s: src/core/x.ts gets write gate and decision owner (padtabel/AC-1)', (_name, paths) => {
    expect(pathLevel('src/core/x.ts', { paths })).toMatchObject({ write: 'gate', decision: 'owner' });
  });

  test('src/web/x.ts falls only under src/**: free and agent (padtabel/AC-1)', () => {
    const paths = { 'src/core/**': { write: 'gate' }, 'src/**': { decision: 'agent' } };
    expect(pathLevel('src/web/x.ts', { paths })).toMatchObject({ write: 'free', decision: 'agent' });
  });
});

describe('padtabel/AC-4 an unreadable row counts as strict, an empty row as free/owner', () => {
  test.each([
    ['unknown column', { write: 'gate', kleur: 'red' }, 'unknown key kleur'],
    ['unknown value', { write: 'strict' }, 'unknown value strict'],
  ])('%s: pathLevel alwaysAsk/decision-pr and check-docs red (padtabel/AC-4)', async (_name, row, text) => {
    const paths = { ...newPaths(), 'extra/**': row };
    expect(pathLevel('extra/x.ts', { paths })).toMatchObject({ write: 'alwaysAsk', decision: 'decision-pr' });
    expect(await messages(paths)).toContain(`.claude/gates.json: paths.extra/**: ${text}`);
  });

  test('a row that is not an object counts as alwaysAsk/decision-pr when read (padtabel/AC-4)', () => {
    expect(pathLevel('extra/x.ts', { paths: { 'extra/**': 'gate' } })).toMatchObject({
      write: 'alwaysAsk',
      decision: 'decision-pr',
    });
  });

  test('{}: pathLevel free/owner and check-docs red with "row without a column" (padtabel/AC-4)', async () => {
    const paths = { ...newPaths(), 'extra/**': {} };
    expect(pathLevel('extra/x.ts', { paths })).toMatchObject({ write: 'free', decision: 'owner' });
    expect(await messages(paths)).toContain('.claude/gates.json: paths.extra/**: row without a column');
  });

  test('paths not an object: the reader throws (padtabel/AC-4)', () => {
    expect(() => derived({ ...fresh(), paths: ['src/**'] })).toThrow();
  });
});
