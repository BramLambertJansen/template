import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { ruleId } from '../support/rule-ids.ts';

// Spec rolhek-leerpunten/AC-5 (lesson #736), evidence file: `gh pr create --head <branch met merge>` stays refused for
// the main session (WS-04, R-ROLE-11), now with a hint. No loosening follows (OV-3): the green rows are regression.
// Ctx: the fixed ctx from the measurement table (the one of rolhek-pr-merge.test.ts), plus `netwerkvormen`.
const config = loadConfig(readFileSync(path.resolve(import.meta.dirname, '../../.claude/gates.json'), 'utf8'));

function verdict(command: string) {
  const decision = decide(
    { tool_name: 'Bash', tool_input: { command } },
    {
      root: '/repo',
      cwd: '/repo',
      config,
      read: () => null,
      committed: () => false,
      isDir: () => false,
      branch: 'feat/x',
      mergeTrusted: true,
      kitTrusted: true,
      netwerkvormen: ['git commit *', 'git push origin HEAD'],
    },
  );
  if (decision.deny.length > 0) return { uitslag: 'deny', reden: decision.deny.join('; ') };
  if (decision.ask.length > 0) return { uitslag: 'ask', reden: decision.ask.join('; ') };
  return { uitslag: decision.allow === true ? 'allow' : 'context', reden: '' };
}

// The refusal of a `--head` with merge is the safety net on the raw text (`rawForbidden`); the hint comes after it.
const WS04 = 'merging or approving via gh or …/pulls/ is forbidden for every role (safety net on the raw text, WS-04)';
// CHANGED (english-conversion-expand/AC-30): the id in the hook message is resolved through ruleId
const AANWIJZING = `the word merge in a branch name counts here (${ruleId('R-ROLE-11')}): choose a branch name without that word (spec rolhek-leerpunten/AC-5)`;

describe('rolhek-leerpunten/AC-5 new behavior: the refusal of --head with merge gets a hint', () => {
  const HEAD = 'gh pr create --head chore/iets-uit-merge --title "fix: x" --body-file f.md';

  test('rolhek-leerpunten/AC-5: the main session stays refused (WS-04)', () => {
    const uitslag = verdict(HEAD);
    expect(uitslag.uitslag).toBe('deny');
    expect(uitslag.reden).toContain(WS04);
  });

  test('rolhek-leerpunten/AC-5: the refusal ends with the #736 text, after the WS-04 refusal and a semicolon with a space', () => {
    expect(verdict(HEAD).reden).toContain(`${WS04}; ${AANWIJZING}`);
  });
});

describe('rolhek-leerpunten/AC-5 regression: what is green now stays green', () => {
  test.each([
    'git add test/scripts/pr-merge.test.ts',
    'git add scripts/kit/pr-merge.mjs',
    'git grep -n "pr:merge" -- docs/template/specs/templateregime.md',
    "git branch --list 'chore/*'",
    // github-route/AC-16 (R-TEST-02): `gh pr create` is refused for every role; `gh pr edit` carries the title case.
    'gh pr edit 1 --title "fix(merge): x" --body-file f.md',
  ])('rolhek-leerpunten/AC-5: the main session may run %s', (command) => {
    const uitslag = verdict(command);
    expect(uitslag.uitslag).not.toBe('deny');
    expect(uitslag.uitslag).not.toBe('ask');
    expect(uitslag.reden).not.toContain(AANWIJZING);
  });

  // `git merge main` is a notice (`context`) for the main session, not a refusal (spec): hence no row here.
  test.each(['gh pr merge 1', 'gh api -X PUT repos/o/r/pulls/1/merge'])(
    'rolhek-leerpunten/AC-5: the main session stays refused for %s, without the #736 text',
    (command) => {
      const uitslag = verdict(command);
      expect(uitslag.uitslag).toBe('deny');
      expect(uitslag.reden).not.toContain(AANWIJZING);
    },
  );

  test('rolhek-leerpunten/AC-5: gh pr create without merge in --head does not get the #736 text', () => {
    const uitslag = verdict('gh pr create --head chore/iets --title "fix(merge): x" --body-file f.md');
    expect(uitslag.reden).not.toContain(AANWIJZING);
  });

  // Refused for another reason than the word in the `--head` value: then the hint does not belong with it.
  test.each([
    'gh pr create --head chore/x --title x --body "please merge"',
    'gh pr create --head merge-x && gh pr merge 1',
    'gh pr create --head feat/merge-x --title "merge it"',
  ])('rolhek-leerpunten/AC-5: refused without the #736 text: %s', (command) => {
    const uitslag = verdict(command);
    expect(uitslag.uitslag).toBe('deny');
    expect(uitslag.reden).not.toContain(AANWIJZING);
  });
});

describe('rolhek-leerpunten/AC-5 new behavior: also the other forms of --head and gh pr create', () => {
  test.each([
    'gh pr create -H chore/iets-uit-merge --title "fix: x" --body-file f.md',
    'gh pr create -Hchore/iets-uit-merge --title "fix: x" --body-file f.md',
    'gh pr create --head=chore/iets-uit-merge --title "fix: x" --body-file f.md',
    'gh pr new --head chore/iets-uit-merge --title "fix: x" --body-file f.md',
    'gh pr --repo o/r create --head chore/iets-uit-merge --title "fix: x" --body-file f.md',
  ])('rolhek-leerpunten/AC-5: the refusal gets the #736 text: %s', (command) => {
    const uitslag = verdict(command);
    expect(uitslag.uitslag).toBe('deny');
    expect(uitslag.reden).toContain(`${WS04}; ${AANWIJZING}`);
  });
});
