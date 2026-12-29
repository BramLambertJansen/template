// A2 of the invariance CLI (spec english-conversion-tools, deel C): the inventory of a test file. Cases and skips come
// from the testteller of the role gate (rails/hooks/lib/test-counter.mjs), so A2 and the role gate never disagree on what
// a test is; describes and expects come from the TypeScript parser, so a call inside a comment, string, template or
// regex never counts.
import ts from 'typescript';
import { telTests } from '../../rails/hooks/lib/test-counter.mjs';

/** @typedef {{ tests: number, skips: number, describes: number, expects: number }} Counts */

/** @param {string} file */
const scriptKind = (file) => (/\.[jt]sx$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

/** The leftmost name of a call chain: `describe.each(t)(…)` → `describe`. @param {ts.Expression} callee */
function root(callee) {
  let node = callee;
  while (ts.isPropertyAccessExpression(node) || ts.isCallExpression(node) || ts.isElementAccessExpression(node))
    node = ts.isCallExpression(node) ? node.expression : node.expression;
  return ts.isIdentifier(node) ? node.text : '';
}

/**
 * Counts of one test file.
 * @param {string} text
 * @param {{ file: string }} options
 * @returns {Counts}
 */
export function testInventoryCounts(text, { file }) {
  const { cases, skips } = telTests(text, file);
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKind(file));
  let describes = 0;
  let expects = 0;
  /** @param {ts.Node} node */
  const visit = (node) => {
    // Only the outermost call of a chain counts: `describe.each(t)(…)` is one describe.
    if (ts.isCallExpression(node) && !(ts.isCallExpression(node.parent) && node.parent.expression === node)) {
      const name = root(node.expression);
      if (name === 'describe' || name === 'suite') describes += 1;
      if (name === 'expect' && ts.isIdentifier(node.expression)) expects += 1;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { tests: cases, skips, describes, expects };
}

/** A drop of these metrics is a loss; for `skips` a rise is. */
const LOSS_WHEN_DOWN = Object.freeze(['tests', 'describes', 'expects']);
const METRICS = /** @type {readonly (keyof Counts)[]} */ (Object.freeze(['tests', 'skips', 'describes', 'expects']));

/**
 * Whether one changed metric is a loss. Fewer skips is growth only when the cases rise at least as much (an unskip);
 * a deleted skipped test is a loss (R-TEST-02).
 * @param {keyof Counts} metric
 * @param {Counts} before
 * @param {Counts} after
 */
function isLoss(metric, before, after) {
  if (metric === 'skips' && after.skips < before.skips) return after.tests - before.tests < before.skips - after.skips;
  return after[metric] < before[metric] === LOSS_WHEN_DOWN.includes(metric);
}

/**
 * `<metric>: <old> -> <new>` for each count that changed in the given direction.
 * @param {string} oldText
 * @param {string} newText
 * @param {{ file: string, loss: boolean }} options
 * @returns {string[]}
 */
function inventoryChanges(oldText, newText, { file, loss }) {
  const before = testInventoryCounts(oldText, { file });
  const after = testInventoryCounts(newText, { file });
  return METRICS.flatMap((metric) => {
    if (before[metric] === after[metric]) return [];
    return isLoss(metric, before, after) === loss
      ? [`${metric}: ${String(before[metric])} -> ${String(after[metric])}`]
      : [];
  });
}

/**
 * A2: `<metric>: <old> -> <new>` for each loss: fewer tests, describes or expects, more skips, or fewer skips without
 * as many new cases (owner, 2026-12-06).
 * @param {string} oldText
 * @param {string} newText
 * @param {{ file: string }} options
 * @returns {string[]}
 */
export function testInventory(oldText, newText, { file }) {
  return inventoryChanges(oldText, newText, { file, loss: true });
}

/**
 * A2 notes: `<metric>: <old> -> <new>` for each growth: more tests, describes or expects, or fewer skips that
 * became cases (AC-33).
 * @param {string} oldText
 * @param {string} newText
 * @param {{ file: string }} options
 * @returns {string[]}
 */
export function testInventoryGrowth(oldText, newText, { file }) {
  return inventoryChanges(oldText, newText, { file, loss: false });
}
