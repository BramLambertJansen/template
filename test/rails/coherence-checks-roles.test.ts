import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { ruleId } from '../support/rule-ids.ts';

// Spec samenhang-checks-rollen (ADR 0068): the messages of the generator name R-WORK-08.
// CHANGED (refactor plan step 3b, R-TEST-02): the tests that only pinned a wording in docs/framework.md or
// .claude/agents/developer.md are gone; the behaviour of the role gate is in test/hooks/role-gate-developer.test.ts.
describe('samenhang-checks-rollen/AC-5: new-resource names R-WORK-08', () => {
  test('samenhang-checks-rollen/AC-5 both messages name R-WORK-08, neither has the owner set the status', () => {
    const source = readFileSync('scripts/kit/new-resource.mjs', 'utf8');
    // GEWIJZIGD (english-conversion-expand/AC-30): the id in the code message is resolved through ruleId
    expect(source.split(`(${ruleId('R-WORK-08')})`).length - 1).toBeGreaterThanOrEqual(2);
    expect(source).not.toMatch(/the owner (sets it to approved|puts it on approved)/);
  });
});
