import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { globMatch, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { OUD, REPO, object, voorbeeldPad } from './padtabel-kit';

// padtabel/AC-2 (ADR 0079 points 5 and 9): nothing gets looser than at 30cc352. Lasting floor: per tracked path and per
// sample path of each glob from the frozen lists and from the current `.claude/gates.json`, the new level is equal or
// stricter. The "old" side is computed here frozen from the fixture (test/rails/fixtures/padtabel), apart from the
// code, so that a later change of reader or table that makes one path looser is red.

const TEKST = readFileSync(path.join(REPO, '.claude/gates.json'), 'utf8');
const RUW = object(JSON.parse(TEKST));

const past = (globs: readonly string[], pad: string) => globs.some((glob) => globMatch(glob, pad));

/** Role gate level as rails/hooks/lib/rolhek.mjs applies it: no gate 0, gate 1, voorReview 2, altijdVragen 3. */
function niveau(
  lijsten: { gates: string[]; voorReview?: string[] | undefined; altijdVragen?: string[] | undefined },
  pad: string,
) {
  if (!past(lijsten.gates, pad)) return 0;
  const voorReview = lijsten.voorReview ?? lijsten.gates;
  if (past(lijsten.altijdVragen ?? voorReview, pad)) return 3;
  return past(voorReview, pad) ? 2 : 1;
}

// CHANGED (roadmap-removed, ADR 0134, owner decision 2026-12-28): both files are gone and so are their rows. Exactly these
// two names; every other path of the frozen lists keeps its floor.
const GONE = new Set(['docs/roadmap.md', 'docs/roadmap-archief.md']);

function kandidaten(): string[] {
  const getrackt = execFileSync('git', ['ls-files'], { cwd: REPO, encoding: 'utf8' }).split('\n').filter(Boolean);
  const paden = typeof RUW['paden'] === 'object' && RUW['paden'] !== null ? Object.keys(RUW['paden']) : [];
  const lijst = (sleutel: string) => (Array.isArray(RUW[sleutel]) ? RUW[sleutel].map(String) : []);
  const globs = [
    ...OUD.gates,
    ...OUD.voorReview,
    ...OUD.altijdVragen,
    ...OUD.toegestaan,
    ...OUD.agentKritiek,
    ...OUD.kritiek,
    ...lijst('gates'),
    ...lijst('voorReview'),
    ...lijst('altijdVragen'),
    ...paden,
  ];
  return [...new Set([...getrackt, ...globs.map(voorbeeldPad).filter((pad) => !GONE.has(pad))])];
}

describe('padtabel/AC-2 equivalence as a floor against 30cc352', () => {
  test('the current .claude/gates.json is in the new shape (padtabel/AC-2)', () => {
    expect(typeof RUW['paden']).toBe('object');
    expect(RUW).not.toHaveProperty('gates');
  });

  const PADEN = kandidaten();
  const nieuweConfig = loadConfig(TEKST);

  test('role gate level new ≥ old for every path (padtabel/AC-2)', () => {
    const losser = PADEN.filter((pad) => niveau(nieuweConfig, pad) < niveau(OUD, pad));
    expect(losser).toEqual([]);
  });
});
