import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { globMatch, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { OLD, REPO, object, examplePath } from './path-table-kit.ts';

// padtabel/AC-2 (ADR 0079 points 5 and 9): nothing gets looser than at 30cc352. Lasting floor: per tracked path and per
// sample path of each glob from the frozen lists and from the current `.claude/gates.json`, the new level is equal or
// stricter. The "old" side is computed here frozen from the fixture (test/rails/fixtures/padtabel), apart from the
// code, so that a later change of reader or table that makes one path looser is red.

const TEXT = readFileSync(path.join(REPO, '.claude/gates.json'), 'utf8');
const RAW = object(JSON.parse(TEXT));

const past = (globs: readonly string[], path: string) => globs.some((glob) => globMatch(glob, path));

/** Role gate level as rails/hooks/lib/role-gate.mjs applies it: no gate 0, gate 1, voorReview 2, altijdVragen 3. */
function level(
  lists: { gates: string[]; voorReview?: string[] | undefined; altijdVragen?: string[] | undefined },
  path: string,
) {
  if (!past(lists.gates, path)) return 0;
  const voorReview = lists.voorReview ?? lists.gates;
  if (past(lists.altijdVragen ?? voorReview, path)) return 3;
  return past(voorReview, path) ? 2 : 1;
}

// CHANGED (roadmap-removed, ADR 0134, owner decision 2026-12-28): both files are gone and so are their rows. Exactly these
// two names; every other path of the frozen lists keeps its floor.
const GONE = new Set(['docs/roadmap.md', 'docs/roadmap-archief.md']);

function candidates(): string[] {
  const tracked = execFileSync('git', ['ls-files'], { cwd: REPO, encoding: 'utf8' }).split('\n').filter(Boolean);
  const paden = typeof RAW['paths'] === 'object' && RAW['paths'] !== null ? Object.keys(RAW['paths']) : [];
  const list = (key: string) => (Array.isArray(RAW[key]) ? RAW[key].map(String) : []);
  const globs = [
    ...OLD.gates,
    ...OLD.voorReview,
    ...OLD.altijdVragen,
    ...OLD.toegestaan,
    ...OLD.agentKritiek,
    ...OLD.kritiek,
    ...list('gates'),
    ...list('voorReview'),
    ...list('altijdVragen'),
    ...paden,
  ];
  return [...new Set([...tracked, ...globs.map(examplePath).filter((path) => !GONE.has(path))])];
}

describe('padtabel/AC-2 equivalence as a floor against 30cc352', () => {
  test('the current .claude/gates.json is in the new shape (padtabel/AC-2)', () => {
    expect(typeof RAW['paths']).toBe('object');
    expect(RAW).not.toHaveProperty('gates');
  });

  const PATHS = candidates();
  const newConfig = loadConfig(TEXT);

  test('role gate level new ≥ old for every path (padtabel/AC-2)', () => {
    const looser = PATHS.filter((path) => level(newConfig, path) < level(OLD, path));
    expect(looser).toEqual([]);
  });
});
