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

  // CHANGED (issue-leerpunt/AC-8, R-TEST-02): the search is the card row; was `gh issue list … --search`.
  test.each(['"Search lessons"', 'docs/operations/recepten.md', 'template.repository', 'open lessons'])(
    'leerlus-bewijs/AC-14: names the search for touched open lessons (%s)',
    (fragment) => {
      expect(stap).toContain(fragment);
    },
  );

  // The closing step must literally be right after the closing line (leerlus/AC-3), so the create form comes first in
  // the text; the order in time is stated in words: the search happens before filing.
  test('leerlus-bewijs/AC-14: the search comes before filing a new lesson', () => {
    const zoek = eerste('"Search lessons"');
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

  // CHANGED (issue-leerpunt/AC-8, R-TEST-02): the script does the target check and the forms are its subcommands; were the
  // `gh issue view|comment|edit|close` forms and, in the cloud, the MCP issue tool.
  test('leerlus-bewijs/AC-14: the target check comes before every write action', () => {
    expect(stap).toMatch(/Before every write the script does the target check[\s\S]{0,100}label `leerpunt`/);
  });

  test.each([
    'pnpm issue:leerpunt comment <nr> <body-file>',
    'pnpm issue:leerpunt update <nr> <title-file> <body-file>',
    'pnpm issue:leerpunt close-duplicate <nr> <nr>',
  ])('leerlus-bewijs/AC-14: the form for updating or closing (%s)', (vorm) => {
    expect(stap).toContain(vorm);
  });

  test('leerlus-bewijs/AC-14: for a duplicate the script posts "duplicaat van #" before closing', () => {
    expect(stap).toMatch(/close-duplicate <nr> <nr>` \(it posts `duplicaat van #<nr>` first\)/);
  });

  test('leerlus-bewijs/AC-14: the cloud uses the same forms, no MCP issue tool', () => {
    expect(stap).toContain('the same locally and in the cloud');
    expect(stap).toMatch(/refuses `gh issue` and the MCP issue tools/);
    expectAbsent(stap, /gh issue (create|comment|edit|close|view|list)|mcp__github__/, {
      recognizes: ['gh issue comment -R o/r 5', 'mcp__github__issue_write'],
      allows: ['pnpm issue:leerpunt comment 5 body.txt'],
    });
  });

  test('leerlus-bewijs/AC-14: no other label than leerpunt is set, only at creation', () => {
    expect(stap).toMatch(/No other labels \(R-ROLE-08\): the script sets `leerpunt` at creation only/);
  });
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

  // CHANGED (issue-leerpunt/AC-1, R-TEST-02): the four allow rules are gone; was that nieuwe-app.md names them at the fork.
  test('leerlus-bewijs/AC-15: nieuwe-app.md says a fork changes template.repository and names no gh issue rule', () => {
    const regel = regelMet(nieuweApp, 'A fork of the template changes `template.repository`');
    expect(regel).toContain('pnpm issue:leerpunt');
    expectAbsent(nieuweApp, /Bash\(gh issue/, {
      recognizes: ['Bash(gh issue create --repo <repo> *)'],
      allows: ['pnpm issue:leerpunt'],
    });
  });
});

// Spec leerlus-bewijs AC-17 (skill text), AC-18 and AC-21, ADR 0109.
// CHANGED (issue-leerpunt/AC-8, R-TEST-02): the MCP route is gone. state_reason and the permission prompt were about that
// route; the close reasons are now proven by test/scripts/issue-leerpunt.test.ts, the owner actions stay below (AC-18).
describe('leerlus-bewijs/AC-17 opleveren step 8: closing in the cloud', () => {
  test('leerlus-bewijs/AC-17: close-resolved closes as completed, and never as not planned by the agent', () => {
    expect(stap).toContain('closes as completed');
    expect(stap).toMatch(/Closing as not planned[^.]*reopening are done by the owner|not planned[\s\S]{0,80}owner/);
  });
});

describe('leerlus-bewijs/AC-18 opleveren step 8: resolved on main, with a reference', () => {
  test('leerlus-bewijs/AC-18: names the outcome "opgelost op main" and ADR 0109', () => {
    expect(stap).toContain('opgelost op main');
    expect(stap).toContain('0109');
  });

  // CHANGED (issue-leerpunt/AC-8, R-TEST-02): one script form posts the comment and closes; was three `gh issue` commands.
  test('leerlus-bewijs/AC-18: names close-resolved, which posts `opgelost: ` and closes as completed', () => {
    const vorm = eerste("pnpm issue:leerpunt close-resolved <nr> '#<nr>'");
    expect(vorm, 'close-resolved missing in step 8').toBeGreaterThanOrEqual(0);
    expect(stap.slice(vorm, vorm + 200)).toContain('`opgelost: <reference>`');
  });

  // CHANGED (english-conversion-rulebook/AC-18): English fragments; was 'commit-SHA' and 'komma'.
  // CHANGED (issue-leerpunt): one reference per call, an ADR by its path; was a comma-separated list with `ADR <nnnn>`.
  test.each(["'#<nr>'", 'docs/template/adr/<NNNN>-<slug>.md', 'commit SHA'])(
    'leerlus-bewijs/AC-18: names the reference forms (%s)',
    (fragment) => {
      expect(stap).toContain(fragment);
    },
  );

  test('leerlus-bewijs/AC-18: every reference must be valid; otherwise no closing but deels', () => {
    // CHANGED (english-conversion-rulebook/AC-18): English key words; was elke verwijzing … geldig and ongeldig … deels.
    expect(stap).toMatch(/reference must be valid/i);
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
