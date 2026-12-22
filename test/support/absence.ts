// Absence test that first proves its pattern (lesson #402). `expect(tekst).not.toMatch(/mandat/i)` stayed green
// while the source mentioned "taakmandaat": a negative assertion with a pattern that does not recognize the forms in the source
// proves nothing. So first: every example in `recognizes` matches (too narrow fails), no example in `allows` matches
// (too broad fails). Only then the absence. The rail `rails/afwezigheid` (eslint.config.js) allows only this route.

import { assert } from 'vitest';

export interface AbsenceExamples {
  /** Every form that can appear in the checked source, per language variant ("mandaat" and "mandate"). */
  readonly recognizes: readonly [string, ...string[]];
  /** Forms that may appear; the pattern must not hit them. */
  readonly allows?: readonly string[];
}

export function expectAbsent(text: string, pattern: RegExp, examples: AbsenceExamples): void {
  // Without g and y: `test()` and `exec()` then do not depend on `lastIndex` of an earlier call.
  const plain = new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, ''));
  if (examples.recognizes.length === 0) {
    throw new Error(`expectAbsent: give at least one example that ${String(pattern)} must recognize`);
  }
  for (const example of examples.recognizes) {
    if (!plain.test(example)) {
      throw new Error(`expectAbsent: ${String(pattern)} does not recognize "${example}"; the pattern is too narrow`);
    }
  }
  for (const example of examples.allows ?? []) {
    if (plain.test(example)) {
      throw new Error(`expectAbsent: ${String(pattern)} hits the allowed "${example}"; the pattern is too broad`);
    }
  }
  // The absence itself is an assertion (lesson #875): only an AssertionError shows that the test fails for the right
  // reason. The setup errors above stay a plain Error; then the test itself is broken.
  const found = plain.exec(text);
  if (found !== null) {
    assert.fail(`expectAbsent: ${String(pattern)} finds "${found[0]}" at position ${String(found.index)} in the text`);
  }
}
