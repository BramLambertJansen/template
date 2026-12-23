import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { minimumRoute } from '../../scripts/kit/route.mjs';

// Spec minimum-route/AC-10: the changed files of ten landed PRs (fixtures/route-corpus.jsonl: status `s`, path `p`),
// against the real path table and floor list. The expected values come from the table in the spec.
const ROOT = path.join(import.meta.dirname, '../..');
const json = (file: string): unknown => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const CORPUS = json('test/scripts/fixtures/route-corpus.jsonl');

/** The changes of one PR of the fixture; `inBase` is every status other than `added`. */
function changesOf(pr: string) {
  const files = isRecord(CORPUS) ? CORPUS[pr] : undefined;
  return (Array.isArray(files) ? files : []).flatMap((file: unknown) =>
    isRecord(file) ? [{ path: String(file['p']), inBase: file['s'] !== 'added' }] : [],
  );
}

const EXPECTED = [
  ['1550', 'one e2e test', 'lite', false],
  ['1640', 'ticket statuses in docs/plans', 'lite', false],
  ['1670', 'docs/operations and plan files', 'lite', true],
  ['1592', 'storage, changed spec', 'full', true],
  ['1654', 'web, changed specs', 'full', true],
  ['1646', 'a skill, CLAUDE.md, docs/operations', 'full', true],
  ['1634', 'ADRs and a spec', 'full', false],
  ['1565', 'dependency major', 'ultra', false],
  ['1662', 'new migration, src/core/api/db', 'ultra', false],
  ['1663', 'role gate', 'ultra', false],
] as const;

describe('minimum-route/AC-10: the corpus of landed PRs', () => {
  test.each(EXPECTED)('minimum-route/AC-10: PR %s (%s) is %s, judge line %s', (...[pr, , route, judged]) => {
    const changes = changesOf(pr);
    expect(changes.length).toBeGreaterThan(0);

    const minimum = minimumRoute(changes, { table: json('.claude/gates.json'), floor: json('.kit/floor.json') });

    expect({ route: minimum.route, judged: minimum.judge.length > 0 }).toStrictEqual({ route, judged });
  });
});
