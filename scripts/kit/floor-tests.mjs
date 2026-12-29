// Floor list (spec floor-list/AC-2): checks that every test named in `.kit/floor.json` still exists. Titles are read
// through the TypeScript AST (R-CODE-01); a title switched off unconditionally counts as missing. The skip words follow
// rails/hooks/lib/test-counter.mjs, except that skipIf/runIf and only keep a test present (OV-3).

import ts from 'typescript';
import { FLOOR_OUTCOMES } from './floor.mjs';

const ROOTS = new Set(['test', 'it', 'describe', 'suite']);
const OFF_ROOTS = new Set(['xit', 'xtest', 'xdescribe']);
const OFF = new Set(['skip', 'todo', 'fixme', 'fails']);
/** Modifiers that keep a call a test or suite registration. */
const MODIFIERS = new Set(['each', 'for', 'concurrent', 'sequential', 'only', 'skipIf', 'runIf', ...OFF]);
/** Modifiers that return a registration function instead of registering: `test.each(rows)`, `test.skipIf(c)`. */
const FACTORIES = new Set(['each', 'for', 'skipIf', 'runIf']);
const SUITE_ROOTS = new Set(['describe', 'suite', 'xdescribe']);
/** The links of a Playwright suite: `test.describe.serial.skip`. */
const SUITE_LINKS = new Set(['describe', 'serial', 'parallel']);

/** @typedef {{ root: string, links: string[] }} Chain links: a property name, or '()' for a call in the callee */

/** @param {ts.Expression} expression @returns {Chain | null} */
function chainOf(expression) {
  if (ts.isIdentifier(expression)) return { root: expression.text, links: [] };
  if (ts.isPropertyAccessExpression(expression)) {
    const inner = chainOf(expression.expression);
    return inner === null ? null : { root: inner.root, links: [...inner.links, expression.name.text] };
  }
  if (ts.isCallExpression(expression)) {
    const inner = chainOf(expression.expression);
    return inner === null ? null : { root: inner.root, links: [...inner.links, '()'] };
  }
  return null;
}

/**
 * The registration a call makes: its title and whether it is switched off unconditionally; null when the call registers
 * no test or suite with a static title.
 * @param {ts.CallExpression} call
 * @returns {{ title: string, off: boolean } | null}
 */
function registration(call) {
  const chain = chainOf(call.expression);
  if (chain === null || !(ROOTS.has(chain.root) || OFF_ROOTS.has(chain.root))) return null;
  const names = chain.links.filter((link) => link !== '()');
  if (names.some((name) => !MODIFIERS.has(name))) return null;
  const last = chain.links.at(-1);
  if (last !== undefined && FACTORIES.has(last)) return null;
  const first = call.arguments[0];
  if (first === undefined || !(ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first))) return null;
  return { title: first.text, off: OFF_ROOTS.has(chain.root) || names.some((name) => OFF.has(name)) };
}

/** @param {ts.Node} node */
function enclosingOff(node) {
  for (let parent = node.parent; parent !== undefined; parent = parent.parent) {
    if (ts.isCallExpression(parent) && registration(parent)?.off === true) return true;
  }
  return false;
}

/**
 * Whether a call switches off what is inside it, whatever its title; `test.describe.skip` included.
 * @param {ts.CallExpression} call
 */
function switchesOff(call) {
  const chain = chainOf(call.expression);
  if (chain === null) return false;
  if (OFF_ROOTS.has(chain.root)) return true;
  const names = chain.links.filter((link) => link !== '()');
  const known = names.every((name) => MODIFIERS.has(name) || SUITE_LINKS.has(name));
  return ROOTS.has(chain.root) && known && names.some((name) => OFF.has(name));
}

/** A test, not a suite, outside every switched-off suite. @param {ts.CallExpression} call */
function isLiveTest(call) {
  if (SUITE_ROOTS.has(chainOf(call.expression)?.root ?? '')) return false;
  for (let parent = call.parent; parent !== undefined; parent = parent.parent) {
    if (ts.isCallExpression(parent) && switchesOff(parent)) return false;
  }
  return true;
}

/**
 * The titles that are registered and not switched off unconditionally in a TS or TSX test file. With `testsOnly`
 * (spec brief-gate/AC-6) suites do not count and a switched-off `test.describe` switches its tests off too.
 * @param {string} text
 * @param {string} file
 * @param {{ testsOnly?: boolean }} [options]
 * @returns {Set<string>}
 */
export function liveTitles(text, file, { testsOnly = false } = {}) {
  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  /** @type {Set<string>} */
  const live = new Set();
  /** @param {ts.Node} node */
  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      const found = registration(node);
      const kept = found !== null && !found.off && (testsOnly ? isLiveTest(node) : !enclosingOff(node));
      if (kept) live.add(found.title);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return live;
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The entries of one outcome; parts that floorShape rejects are left out here.
 * @param {unknown} list @param {string} outcome
 * @returns {{ file: string, titles: string[] }[]}
 */
function entriesOf(list, outcome) {
  const outcomes = isObject(list) ? list['outcomes'] : undefined;
  const entries = isObject(outcomes) ? outcomes[outcome] : undefined;
  if (!Array.isArray(entries)) return [];
  return entries.flatMap((entry) => {
    if (!isObject(entry) || typeof entry['file'] !== 'string') return [];
    const titles = Array.isArray(entry['titles']) ? entry['titles'].filter((t) => typeof t === 'string') : [];
    return [{ file: entry['file'], titles }];
  });
}

/**
 * One line per listed test file or title that is gone (floor-list/AC-2); shape errors are floorShape's job.
 * @param {unknown} list the parsed `.kit/floor.json`
 * @param {(file: string) => string | null} read
 * @returns {string[]}
 */
export function floorViolations(list, read) {
  return FLOOR_OUTCOMES.flatMap((outcome) =>
    entriesOf(list, outcome).flatMap(({ file, titles }) => {
      const text = read(file);
      if (text === null) return [`${outcome}: ${file}: file missing`];
      if (file.endsWith('.sql')) return [];
      const live = liveTitles(text, file);
      return titles.filter((title) => !live.has(title)).map((title) => `${outcome}: ${file}: test "${title}" missing`);
    }),
  );
}
