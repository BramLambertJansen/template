// ADR 0056: one bounded UI exception. The paths and owner review set the scope.
import { canonicalPath } from './task-authority.mjs';
import { telTests } from './test-counter.mjs';

/** @param {string} file */
export function isCoreUiSource(file) {
  return canonicalPath(file) && /^src\/core\/web\/(?:ui|copy)\/.+\.(?:ts|tsx)$/.test(file) && !/\.(?:test|spec)\./.test(file);
}

/** @param {string} file */
export function isUiTest(file) {
  return canonicalPath(file) && (
    /^src\/(?:core\/web\/(?:ui|copy)|web\/(?:ui|copy|features|routes))\/.+\.(?:test|spec)\.tsx?$/.test(file) ||
    /^e2e\/[^/]+\.spec\.ts$/.test(file) || /^test\/ui\/[^/]+\.test\.ts$/.test(file)
  );
}

// Counting test cases and skips (lesson #424): script files via the lexer in `test-counter.mjs`, so that comments,
// strings and brackets in a test.each table never count. The substantive quality of tests stays with owner review.
const SCRIPT = /\.(?:[cm]?[jt]s|[jt]sx)$/;
/** Pgtap and other non-script files: the existing heuristic, unchanged. */
const SQL_SKIP = /\.(?:skip|todo|fixme)\s*\(|\b(?:xit|xtest|xdescribe)\s*\(|\bskip\s*\(/g;
const SQL_CASES = /\b(?:test|it)(?:\.each\b[^(]*\([^)]*\))?\s*\(/g;

/** @param {string} text @param {string} file @returns {{ cases: number, skips: number, conditional: number }} */
function count(text, file) {
  if (SCRIPT.test(file)) return telTests(text, file);
  return { cases: (text.match(SQL_CASES) ?? []).length, skips: (text.match(SQL_SKIP) ?? []).length, conditional: 0 };
}

/** @param {string} before @param {string} after @param {string} file repo path; the extension picks the counter */
export function testChangeRisk(before, after, file) {
  const countBefore = count(before, file);
  const countAfter = count(after, file);
  if (countAfter.skips > countBefore.skips) return 'skip';
  // Spec voorwaardelijke-tests AC-3: only a rise, and only in a file that already had cases.
  if (countBefore.cases > 0 && countAfter.conditional > countBefore.conditional) return 'skip';
  return countAfter.cases < countBefore.cases ? 'removed' : null;
}
