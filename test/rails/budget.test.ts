import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { z } from 'zod';
import {
  BLOCKING,
  compare,
  EFFORT_RANK,
  failing,
  frontmatterValue,
  MODEL_RANK,
  modelRanks,
  render,
} from '../../scripts/kit/budget.mjs';

// scripts/kit/budget.mjs (`pnpm check:budget`): pure comparison, model ranking and the shape of .kit/budget.json.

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

test('product size is informational: never over or new, never failing', () => {
  const rows = compare({ 'product.bytes': 1 }, { 'product.bytes': 9, 'product.files': 2 });
  expect(rows.map((r) => r.status)).toEqual(['info', 'info']);
  expect(failing(rows)).toBe(false);
  expect(failing(compare({ 'factory.bytes': 1 }, { 'factory.bytes': 2 }))).toBe(true);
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

test('frontmatterValue reads only the frontmatter', () => {
  expect(frontmatterValue('---\nmodel: opus\neffort: high\n---\nmodel: haiku\n', 'model')).toBe('opus');
  expect(frontmatterValue('no frontmatter\nmodel: haiku\n', 'model')).toBe('');
});

test('the check only reports until decision D1', () => {
  expect(BLOCKING).toBe(false);
});

// Static shape only: a changed size or count is shown by `pnpm check:budget`, never by a red unit test.
const size = z.strictObject({ files: z.number(), bytes: z.number() });
const budgetShape = z.strictObject({
  $comment: z.string(),
  product: size,
  factory: size,
  counts: z.record(z.string(), z.number()),
  agents: z.record(z.string(), z.strictObject({ model: z.enum(MODEL_RANK), effort: z.enum(EFFORT_RANK) })),
});

test('.kit/budget.json has the expected keys and value types', () => {
  const parsed = budgetShape.safeParse(JSON.parse(readFileSync('.kit/budget.json', 'utf8')));
  expect(parsed.success).toBe(true);
});
