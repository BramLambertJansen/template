import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { ruleId } from '../support/rule-ids.ts';

// Spec samenhang-checks-rollen (ADR 0068): the messages of the generator name R-WORK-08.
// CHANGED (refactor plan step 3b, R-TEST-02): the tests that only pinned a wording in docs/framework.md or
// .claude/agents/developer.md are gone; the behaviour of the role gate is in test/hooks/rolhek-developer.test.ts.
describe('samenhang-checks-rollen/AC-5: new-resource noemt R-WERK-08', () => {
  test('samenhang-checks-rollen/AC-5 beide meldingen noemen R-WERK-08, geen van beide laat de eigenaar de status zetten', () => {
    const bron = readFileSync('scripts/kit/new-resource.mjs', 'utf8');
    // GEWIJZIGD (english-conversion-expand/AC-30): the id in the code message is resolved through ruleId
    expect(bron.split(`(${ruleId('R-WERK-08')})`).length - 1).toBeGreaterThanOrEqual(2);
    expect(bron).not.toMatch(/de eigenaar (hem op goedgekeurd zet|zet hem op goedgekeurd)/);
  });
});
