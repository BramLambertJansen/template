import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import {
  BLOCKING,
  compare,
  EFFORT_RANK,
  frontmatterWaarde,
  MODEL_RANK,
  measure,
  modelRanks,
  plat,
  render,
} from '../../scripts/kit/budget.mjs';

// scripts/kit/budget.mjs (`pnpm check:budget`): pure comparison, model ranking and the recorded .kit/budget.json.

const status = (r: Record<string, number>, m: Record<string, number>) =>
  compare(r, m).map((x) => `${x.key}:${x.status}`);

test('compare reports growth, shrinkage, equal, new and removed keys', () => {
  expect(status({ a: 1, b: 5, c: 3, d: 2 }, { a: 2, b: 4, c: 3, e: 9 })).toEqual([
    'a:over',
    'b:under',
    'c:equal',
    'd:removed',
    'e:new',
  ]);
});

test('render lists over and under budget lines and names model ranks', () => {
  const lines = render(
    compare({ 'count.adrs': 1, 'count.specs': 3, 'model.x': 1 }, { 'count.adrs': 2, 'count.specs': 2, 'model.x': 2 }),
  );
  expect(lines).toContain('over budget: count.adrs 1 -> 2');
  expect(lines).toContain('under budget: count.specs 3 -> 2; lower .kit/budget.json');
  expect(lines).toContain('over budget: model.x sonnet -> opus');
});

test('models rank haiku < sonnet < opus and efforts low < medium < high < xhigh < max', () => {
  expect(MODEL_RANK).toEqual(['haiku', 'sonnet', 'opus']);
  expect(EFFORT_RANK).toEqual(['low', 'medium', 'high', 'xhigh', 'max']);
  const ranks = modelRanks({ a: { model: 'opus', effort: 'low' }, b: { model: 'haiku', effort: 'max' } });
  expect(ranks).toEqual({ 'model.a': 2, 'effort.a': 0, 'model.b': 0, 'effort.b': 4 });
});

test('frontmatterWaarde reads only the frontmatter', () => {
  expect(frontmatterWaarde('---\nmodel: opus\neffort: high\n---\nmodel: haiku\n', 'model')).toBe('opus');
  expect(frontmatterWaarde('no frontmatter\nmodel: haiku\n', 'model')).toBe('');
});

test('the check only reports until decision D1', () => {
  expect(BLOCKING).toBe(false);
});

// Report only: a changed size or count is shown by `pnpm check:budget`, not a red test. What must match is the shape
// of the file (same keys as the measurement) and the agent models, which change rarely and on purpose.
test('.kit/budget.json has the keys and agent models of today`s measurement', async () => {
  const measured = await measure(process.cwd());
  const recorded = unsafeCast<typeof measured>(
    JSON.parse(readFileSync('.kit/budget.json', 'utf8')),
    'the file is written by check:budget --write in the shape of measure()',
  );
  expect(Object.keys(plat(recorded)).sort()).toEqual(Object.keys(plat(measured)).sort());
  expect(recorded.agents).toEqual(measured.agents);
}, 60_000);
