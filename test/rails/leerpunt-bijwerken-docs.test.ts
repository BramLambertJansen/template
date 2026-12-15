import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';
import { ruleId } from '../support/rule-ids.ts';

// Spec leerlus-bewijs AC-14 and AC-15, ADR 0101: text checks on the skill `opleveren` (step 8), docs/framework.md,
// AGENTS.md and docs/nieuwe-app.md. Only fragments that carry meaning, no whole sentences.
const SKILL = readFileSync('.claude/skills/opleveren/SKILL.md', 'utf8');
const framework = readFileSync('docs/framework.md', 'utf8');
const agents = readFileSync('AGENTS.md', 'utf8');
const nieuweApp = readFileSync('docs/nieuwe-app.md', 'utf8');

/** Step 8 (Lesson) of "Cleanup": from the line `8. Lesson` up to the next heading or the end. */
function stap8(): string {
  // CHANGED (english-conversion-rulebook/AC-18): the step is English; was /^8\. Leerpunt/m.
  const start = SKILL.search(/^8\. Lesson/m);
  if (start < 0) return '';
  const rest = SKILL.slice(start);
  const volgende = rest.slice(1).search(/^## /m);
  return volgende < 0 ? rest : rest.slice(0, volgende + 1);
}
const stap = stap8();
const eerste = (tekst: string): number => stap.indexOf(tekst);

/** The line of framework.md or AGENTS.md that contains a rule id or phrase. */
const regelMet = (tekst: string, zin: string): string => tekst.split('\n').find((regel) => regel.includes(zin)) ?? '';

describe('leerlus-bewijs/AC-14 opleveren step 8: align, update and close', () => {
  test('leerlus-bewijs/AC-14: the lesson step can be found', () => {
    expect(stap.length).toBeGreaterThan(200);
  });

  test.each(['gh issue list', '--label leerpunt', '--state open', '--search'])(
    'leerlus-bewijs/AC-14: names the search for touched open lessons (%s)',
    (fragment) => {
      expect(stap).toContain(fragment);
    },
  );

  // The closing step must literally be right after the closing line (leerlus/AC-3), so `gh issue create` comes first in
  // the text; the order in time is stated in words: the search happens before filing.
  test('leerlus-bewijs/AC-14: the search comes before filing a new lesson', () => {
    const zoek = eerste('gh issue list');
    expect(zoek).toBeGreaterThanOrEqual(0);
    // CHANGED (english-conversion-rulebook/AC-18): English key words; was /vóór het indienen/i.
    expect(stap.slice(Math.max(0, zoek - 300), zoek)).toMatch(/before filing/i);
  });

  // CHANGED (leerlus-bewijs/AC-14): the PR section heading is English (spec english-conversion-strings, part Z); was
  // '## Leerpunt'.
  test.each(['opgelost', 'deels', 'zelfde les opnieuw', 'Closes #', '## Lesson'])(
    'leerlus-bewijs/AC-14: names the outcome per touched lesson (%s)',
    (fragment) => {
      expect(stap).toContain(fragment);
    },
  );

  // Step 8 runs after the merge; a fixed lesson must therefore already be in the PR (ADR 0101 point 6, Revised).
  test('leerlus-bewijs/AC-14: CI loop step 1 names the search before opening the PR with Closes and ## Lesson', () => {
    // CHANGED (english-conversion-rulebook/AC-18): the heading, step 2 and the key words are English; was /^## CI-lus tot groen/m, /^2\. Wacht met/m and
    // /vóór het openen van de PR/i.
    const start = SKILL.search(/^## CI loop until green/m);
    const eind = SKILL.search(/^2\. Wait with/m);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(eind).toBeGreaterThan(start);
    const stap1 = SKILL.slice(start, eind);
    expect(stap1).toMatch(/before opening the PR/i);
    expect(stap1).toContain('Closes #<nr>');
    // CHANGED (leerlus-bewijs/AC-14): the PR section heading is English (part Z); was '## Leerpunt'.
    expect(stap1).toContain('## Lesson');
  });

  // CHANGED (english-conversion-rulebook/AC-18): the closing line is English; was 'geen open leerpunt geraakt'.
  test('leerlus-bewijs/AC-14: the closing line is "no open lesson touched"', () => {
    expect(stap).toContain('no open lesson touched');
  });

  test('leerlus-bewijs/AC-14: the target check (gh issue view … --json labels) comes before every write action', () => {
    expect(stap).toMatch(/gh issue view[^\n]*--json[^\n]*labels/);
    const view = eerste('gh issue view');
    for (const schrijf of ['gh issue comment', 'gh issue edit', 'gh issue close']) {
      expect(eerste(schrijf), `${schrijf} missing in step 8`).toBeGreaterThanOrEqual(0);
      expect(view, `gh issue view is not before ${schrijf}`).toBeGreaterThanOrEqual(0);
      expect(view).toBeLessThan(eerste(schrijf));
    }
  });

  test.each(['gh issue comment --repo', 'gh issue edit --repo', 'gh issue close --repo'])(
    'leerlus-bewijs/AC-14: the gh form from AC-12 (%s)',
    (vorm) => {
      expect(stap).toContain(vorm);
    },
  );

  test('leerlus-bewijs/AC-14: the gh forms use --body-file, --title and --duplicate-of, not -R', () => {
    expect(stap).toContain('--body-file');
    expect(stap).toContain('--title');
    expect(stap).toContain('--duplicate-of');
    expectAbsent(stap, /gh issue (comment|edit|close) -R/, {
      recognizes: ['gh issue comment -R o/r 5', 'gh issue edit -R o/r 5', 'gh issue close -R o/r 5'],
      allows: ['gh issue comment --repo o/r 5'],
    });
  });

  test('leerlus-bewijs/AC-14: for a duplicate first gh issue comment with "duplicaat van #", then gh issue close --duplicate-of', () => {
    const comment = eerste('duplicaat van #');
    expect(comment).toBeGreaterThanOrEqual(0);
    const sluit = stap.search(/gh issue close[^\n]*--duplicate-of|--duplicate-of[^\n]*gh issue close/);
    expect(sluit).toBeGreaterThanOrEqual(0);
    expect(comment).toBeLessThan(stap.indexOf('--duplicate-of'));
  });

  test('leerlus-bewijs/AC-14: in the cloud the MCP issue tool for the same actions plus labels', () => {
    expect(stap).toMatch(/MCP[^\n]*(comment|bijwerk)/i);
    expect(stap).toMatch(/MCP[\s\S]{0,400}label/i);
  });

  test.each(['`leerpunt`', '`leerpunt-onvolledig`', '`leerpunt-zonder-bewijs`'])(
    'leerlus-bewijs/AC-14: the MCP main session never sets the label %s',
    (label) => {
      // CHANGED (english-conversion-rulebook/AC-18): English key word; was /nooit/i.
      const na = stap.split(/never/i).slice(1);
      expect(na.some((deel) => deel.slice(0, 250).includes(label))).toBe(true);
    },
  );
});

describe('leerlus-bewijs/AC-15 framework, AGENTS.md and nieuwe-app refer to ADR 0101', () => {
  test.each(['R-WERK-13', 'R-ROL-07', 'R-ROL-12', 'R-SEC-09'])(
    'leerlus-bewijs/AC-15: framework %s names updating and closing as a duplicate with ADR 0101',
    (id) => {
      // CHANGED (english-conversion-expand/AC-30): the rulebook id is resolved through ruleId
      const regel = regelMet(framework, `**${ruleId(id)}**`);
      expect(regel.length).toBeGreaterThan(0);
      expect(regel).toContain('0101');
      // CHANGED (english-conversion-rulebook/AC-21): the framework line is English; was /duplicaat/i and /bijwerk/i;
      // code spans are left out so the flag `--duplicate-of` does not count as the word
      expect(regel.replace(/`[^`]*`/g, '')).toMatch(/\bduplicate\b/i);
      expect(regel).toMatch(/\bupdat(?:e|es|ing)\b/i);
    },
  );

  test('leerlus-bewijs/AC-15: AGENTS.md, the rule on external services, names updating and closing as a duplicate with ADR 0101', () => {
    // CHANGED (english-conversion-rulebook/AC-11): AGENTS.md is English; was 'Externe diensten via hun CLI',
    // '(aanmaken, bijwerken, sluiten)' and /bijwerk/i
    const regel = regelMet(agents, 'External services via their CLI');
    expect(regel.length).toBeGreaterThan(0);
    expect(regel).toContain('0101');
    // CHANGED (leerlus-bewijs/AC-21, ADR 0109): was `/duplicaat/i`; AGENTS.md now says "close" instead of "close as
    // duplicate" (the owner, 2026-11-24). The reference to 0101 and "update" stay.
    expect(regel).toContain('(create, update, close)');
    expect(regel).toMatch(/\bupdate\b/i);
  });

  test('leerlus-bewijs/AC-15: nieuwe-app.md refers to 0101', () => {
    expect(nieuweApp).toContain('0101');
  });

  test.each(['comment', 'edit', 'close'])(
    'leerlus-bewijs/AC-15: nieuwe-app.md names the allow rule for gh issue %s at the fork',
    (actie) => {
      expect(nieuweApp).toContain(`Bash(gh issue ${actie} --repo <repo> *)`);
    },
  );

  test('leerlus-bewijs/AC-15: the three allow rules are on the same line as the existing one for gh issue create', () => {
    const regel = regelMet(nieuweApp, 'Bash(gh issue create --repo <repo> --label leerpunt *)');
    expect(regel).toContain('Bash(gh issue comment --repo <repo> *)');
    expect(regel).toContain('Bash(gh issue edit --repo <repo> *)');
    expect(regel).toContain('Bash(gh issue close --repo <repo> *)');
  });
});

// Spec leerlus-bewijs AC-17 (skill text), AC-18 and AC-21, ADR 0109.
describe('leerlus-bewijs/AC-17 opleveren step 8: the MCP route in the cloud', () => {
  test('leerlus-bewijs/AC-17: names state_reason completed (after the comment) or duplicate, and never not_planned or reopening', () => {
    expect(stap).toContain('state_reason');
    expect(stap).toMatch(/state_reason[^\n]*`completed`|`completed`[^\n]*state_reason/);
    expect(stap).toMatch(/state_reason[^\n]*`duplicate`|`duplicate`[^\n]*state_reason/);
    // CHANGED (english-conversion-rulebook/AC-18): English key words; was /nooit/i and /heropen|`open`/i.
    const na = stap.split(/never/i).slice(1);
    expect(na.some((deel) => deel.slice(0, 200).includes('not_planned'))).toBe(true);
    expect(na.some((deel) => /reopen|`open`/i.test(deel.slice(0, 250)))).toBe(true);
  });

  test('leerlus-bewijs/AC-17: every MCP write action is a permission prompt; without an onlooker the route stands still', () => {
    // CHANGED (english-conversion-rulebook/AC-18): English key words; was /toestemmingsprompt/i and /stil/i.
    expect(stap).toMatch(/permission prompt/i);
    expect(stap).toMatch(/stands still/i);
  });
});

describe('leerlus-bewijs/AC-18 opleveren step 8: resolved on main, with a reference', () => {
  test('leerlus-bewijs/AC-18: names the outcome "opgelost op main" and ADR 0109', () => {
    expect(stap).toContain('opgelost op main');
    expect(stap).toContain('0109');
  });

  test('leerlus-bewijs/AC-18: the three commands are in order: gh issue view, gh issue comment with `opgelost: `, gh issue close --reason completed', () => {
    const tekst = eerste('opgelost: ');
    expect(tekst, 'the comment `opgelost: ` missing in step 8').toBeGreaterThanOrEqual(0);
    const sluit = stap.search(/gh issue close --repo <repo> <nr> --reason completed/);
    expect(sluit, 'gh issue close --repo <repo> <nr> --reason completed missing').toBeGreaterThanOrEqual(0);
    const view = stap.search(/gh issue view <nr> --repo <repo> --json labels,state,url/);
    expect(view).toBeGreaterThanOrEqual(0);
    const comment = stap.slice(0, tekst).lastIndexOf('gh issue comment --repo <repo> <nr> --body-file');
    expect(
      comment,
      'gh issue comment --repo <repo> <nr> --body-file is not before `opgelost: `',
    ).toBeGreaterThanOrEqual(0);
    expect(view).toBeLessThan(comment);
    expect(comment).toBeLessThan(sluit);
    expect(tekst).toBeLessThan(sluit);
  });

  // CHANGED (english-conversion-rulebook/AC-18): English fragments; was 'commit-SHA' and 'komma'.
  test.each(['#<nr>', 'ADR <nnnn>', 'commit SHA', 'comma'])(
    'leerlus-bewijs/AC-18: names the reference forms (%s)',
    (fragment) => {
      expect(stap).toContain(fragment);
    },
  );

  test('leerlus-bewijs/AC-18: every reference must be valid; otherwise no closing but deels', () => {
    // CHANGED (english-conversion-rulebook/AC-18): English key words; was elke verwijzing … geldig and ongeldig … deels.
    expect(stap).toMatch(/every reference[^\n]*valid|valid[^\n]*every reference/i);
    expect(stap).toMatch(/invalid[\s\S]{0,200}deels|deels[\s\S]{0,200}invalid/i);
  });

  test('leerlus-bewijs/AC-18: not planned, outdated and reopening stay with the owner', () => {
    expect(stap).toMatch(/not\s+planned/);
    // CHANGED (english-conversion-rulebook/AC-18): English key words; was /achterhaald/, /heropen/ and /eigenaar/.
    expect(stap).toMatch(/outdated/);
    expect(stap).toMatch(/reopen/);
    expect(stap).toMatch(/owner/);
  });

  test.each(['R-ROL-12', 'R-SEC-09', 'R-WERK-13'])(
    'leerlus-bewijs/AC-18: framework %s names closing as resolved with a reference and ADR 0109',
    (id) => {
      // CHANGED (english-conversion-expand/AC-30): the rulebook id is resolved through ruleId
      const regel = regelMet(framework, `**${ruleId(id)}**`);
      expect(regel.length).toBeGreaterThan(0);
      expect(regel).toContain('0109');
      // CHANGED (english-conversion-rulebook/AC-21): the framework line is English; was /opgelost/i and /verwijzing/i
      // (R-WERK-13 keeps the parsed comment `opgelost: <verwijzing>` in a code span)
      expect(regel).toMatch(/\bresolved\b/i);
      expect(regel).toMatch(/\breference\b|<verwijzing>/i);
    },
  );
});

describe('leerlus-bewijs/AC-21 AGENTS.md: close instead of close as a duplicate', () => {
  test('leerlus-bewijs/AC-21: the rule on external services names "a lesson issue (create, update, close)"', () => {
    // CHANGED (english-conversion-rulebook/AC-11): AGENTS.md is English; was 'Externe diensten via hun CLI' and
    // 'een leerpunt-issue (aanmaken, bijwerken, sluiten)'
    const regel = regelMet(agents, 'External services via their CLI');
    expect(regel).toContain('a lesson issue (create, update, close)');
    expect(regel).toContain('0101');
  });

  test('leerlus-bewijs/AC-21: "sluiten als duplicaat" no longer occurs in AGENTS.md', () => {
    expectAbsent(agents, /sluiten als duplicaat/i, {
      recognizes: ['sluiten als duplicaat', 'Sluiten als duplicaat'],
      allows: ['sluiten', 'sluiten) of een PR'],
    });
    // CHANGED (english-conversion-rulebook/AC-11): the English equivalent beside the Dutch absence assertion
    expectAbsent(agents, /close as (?:a )?duplicate/i, {
      recognizes: ['close as duplicate', 'Close as a duplicate'],
      allows: ['close', 'close) or a PR'],
    });
  });
});
