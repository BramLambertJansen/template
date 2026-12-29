import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';
import { ruleId } from '../support/rule-ids.ts';

// Spec leerlus-bewijs AC-14 and AC-15, ADR 0101: text checks on the skill `deliver` (the lesson step), docs/framework.md,
// AGENTS.md and docs/app-naslag.md. Only fragments that carry meaning, no whole sentences.
const SKILL = readFileSync('.claude/skills/deliver/lessons.md', 'utf8');
const PULL_REQUEST = readFileSync('.claude/skills/deliver/pull-request.md', 'utf8');
const framework = readFileSync('docs/framework.md', 'utf8');
const agents = readFileSync('AGENTS.md', 'utf8');
// CHANGED (old-app-route-removed, ADR 0133, PR 2): the text for a fork moved from the page of the old route to app-naslag.md.
const reference = readFileSync('docs/app-naslag.md', 'utf8');

/** The lesson step of `deliver`, up to the next heading or the end. */
// CHANGED (deliver/AC-9, R-TEST-02): the lesson step is the file lessons.md of `deliver`, without a number.
function step8(): string {
  // CHANGED (english-conversion-rulebook/AC-18): the step is English; was /^8\. Leerpunt/m.
  const start = SKILL.search(/^Lesson \(ADR 0059\)/m);
  if (start < 0) return '';
  const rest = SKILL.slice(start);
  const next = rest.slice(1).search(/^## /m);
  return next < 0 ? rest : rest.slice(0, next + 1);
}
const step = step8();
const first = (text: string): number => step.indexOf(text);

// CHANGED (spec retro, AC-14, ticket 69, R-TEST-02): the forms, what they post and the label rule left step 8 for the
// recipe card and R-WORK-13; those assertions read them there.
const card = readFileSync('docs/operations/recepten.md', 'utf8');
/** The row of the recipe card whose task starts with `task`. */
const row = (task: string): string => card.split('\n').find((line) => line.startsWith(`| ${task}`)) ?? '';
const rWork13 = (): string => framework.split('\n').find((line) => line.startsWith('- **R-WORK-13**')) ?? '';

/** The line of framework.md or AGENTS.md that contains a rule id or phrase. */
const lineWith = (text: string, sentence: string): string =>
  text.split('\n').find((line) => line.includes(sentence)) ?? '';

describe('leerlus-bewijs/AC-14 deliver lesson step: align, update and close', () => {
  test('leerlus-bewijs/AC-14: the lesson step can be found', () => {
    expect(step.length).toBeGreaterThan(200);
  });

  // CHANGED (issue-leerpunt/AC-8, R-TEST-02): the search is the card row; was `gh issue list … --search`.
  test.each(['"Search lessons"', 'docs/operations/recepten.md', 'template.repository', 'open lessons'])(
    'leerlus-bewijs/AC-14: names the search for touched open lessons (%s)',
    (fragment) => {
      expect(step).toContain(fragment);
    },
  );

  // The closing step must literally be right after the closing line (leerlus/AC-3), so the create form comes first in
  // the text; the order in time is stated in words: the search happens before filing.
  test('leerlus-bewijs/AC-14: the search comes before filing a new lesson', () => {
    const search = first('"Search lessons"');
    expect(search).toBeGreaterThanOrEqual(0);
    // CHANGED (english-conversion-rulebook/AC-18): English key words; was /vóór het indienen/i.
    expect(step.slice(Math.max(0, search - 300), search)).toMatch(/before filing/i);
  });

  // CHANGED (leerlus-bewijs/AC-14): the PR section heading is English (spec english-conversion-strings, part Z); was
  // '## Leerpunt'.
  test.each(['opgelost', 'deels', 'zelfde les opnieuw', 'Closes #', '## Lesson'])(
    'leerlus-bewijs/AC-14: names the outcome per touched lesson (%s)',
    (fragment) => {
      expect(step).toContain(fragment);
    },
  );

  // Step 8 runs after the merge; a fixed lesson must therefore already be in the PR (ADR 0101 point 6, Revised).
  test('leerlus-bewijs/AC-14: the CI loop names the search before opening the PR with Closes and ## Lesson', () => {
    // CHANGED (english-conversion-rulebook/AC-18): the heading, step 2 and the key words are English; was /^## CI-lus tot groen/m, /^2\. Wacht met/m and
    // /vóór het openen van de PR/i.
    // CHANGED (deliver/AC-9, R-TEST-02): step 2 of the CI loop in pull-request.md; was step 1 of the one file.
    const start = PULL_REQUEST.search(/^2\. \*\*Lessons/m);
    const end = PULL_REQUEST.search(/^3\. /m);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const step1 = PULL_REQUEST.slice(start, end);
    expect(step1).toMatch(/before opening the PR/i);
    expect(step1).toContain('Closes #<nr>');
    // CHANGED (leerlus-bewijs/AC-14): the PR section heading is English (part Z); was '## Leerpunt'.
    expect(step1).toContain('## Lesson');
  });

  // CHANGED (english-conversion-rulebook/AC-18): the closing line is English; was 'geen open leerpunt geraakt'.
  test('leerlus-bewijs/AC-14: the closing line is "no open lesson touched"', () => {
    expect(step).toContain('no open lesson touched');
  });

  // CHANGED (issue-leerpunt/AC-8, R-TEST-02): the script does the target check and the forms are its subcommands; were the
  // `gh issue view|comment|edit|close` forms and, in the cloud, the MCP issue tool.
  // CHANGED (retro/AC-14): read from the full rule R-ROLE-07 instead of step 8.
  test('leerlus-bewijs/AC-14: the target check comes before every write action', () => {
    expect(lineWith(framework, '**R-ROLE-07**')).toContain(
      'checks before every write that the number is an open lesson and before a closing that the account counts',
    );
  });

  // CHANGED (retro/AC-14): the forms are rows of the recipe card.
  test.each([
    ['Comment on a lesson', 'pnpm issue:leerpunt comment <nr> <body-file>'],
    ['Update the title and body of a lesson', 'pnpm issue:leerpunt update <nr> <title-file> <body-file>'],
    ['Close a lesson as a duplicate', 'pnpm issue:leerpunt close-duplicate <nr> <nr>'],
  ])('leerlus-bewijs/AC-14: the form for updating or closing (%s)', (task, form) => {
    expect(row(task)).toContain(form);
  });

  // CHANGED (retro/AC-14): read from the card row.
  test('leerlus-bewijs/AC-14: for a duplicate the script posts "duplicaat van #" before closing', () => {
    expect(row('Close a lesson as a duplicate')).toContain('posts `duplicaat van #<nr>`');
  });

  // CHANGED (retro/AC-14): "the same in the cloud" is the Cloud column of the card, the refusal is R-SEC-09 and R-ROLE-12.
  test('leerlus-bewijs/AC-14: the cloud uses the same forms, no MCP issue tool', () => {
    for (const task of ['Create a lesson', 'Comment on a lesson', 'Update the title', 'Close a lesson as a duplicate'])
      expect(row(task).endsWith('| same |'), task).toBe(true);
    expect(lineWith(framework, '**R-ROLE-12**')).toContain('no issue tool');
    expect(lineWith(framework, '**R-SEC-09**')).toContain('only through `pnpm issue:leerpunt`');
    for (const text of [step, row('Comment on a lesson')])
      expectAbsent(text, /gh issue (create|comment|edit|close|view|list)|mcp__github__/, {
        recognizes: ['gh issue comment -R o/r 5', 'mcp__github__issue_write'],
        allows: ['pnpm issue:leerpunt comment 5 body.txt'],
      });
  });

  // CHANGED (retro/AC-14): the label rule reads R-WORK-13 and the card row.
  test('leerlus-bewijs/AC-14: no other label than leerpunt is set, only at creation', () => {
    expect(rWork13()).toContain('no other label');
    expect(row('Create a lesson')).toContain('the label `leerpunt` is set');
  });
});

describe('leerlus-bewijs/AC-15 framework, AGENTS.md and app-naslag.md refer to ADR 0101', () => {
  test.each(['R-WERK-13', 'R-ROL-07', 'R-ROL-12', 'R-SEC-09'])(
    'leerlus-bewijs/AC-15: framework %s names updating and closing as a duplicate with ADR 0101',
    (id) => {
      // CHANGED (english-conversion-expand/AC-30): the rulebook id is resolved through ruleId
      const line = lineWith(framework, `**${ruleId(id)}**`);
      expect(line.length).toBeGreaterThan(0);
      expect(line).toContain('0101');
      // CHANGED (english-conversion-rulebook/AC-21): the framework line is English; was /duplicaat/i and /bijwerk/i;
      // code spans are left out so the flag `--duplicate-of` does not count as the word
      expect(line.replace(/`[^`]*`/g, '')).toMatch(/\bduplicate\b/i);
      expect(line).toMatch(/\bupdat(?:e|es|ing)\b/i);
    },
  );

  test('leerlus-bewijs/AC-15: AGENTS.md, the rule on external services, names updating and closing as a duplicate with ADR 0101', () => {
    // CHANGED (english-conversion-rulebook/AC-11): AGENTS.md is English; was 'Externe diensten via hun CLI',
    // '(aanmaken, bijwerken, sluiten)' and /bijwerk/i
    const line = lineWith(agents, 'External services via their CLI');
    expect(line.length).toBeGreaterThan(0);
    expect(line).toContain('0101');
    // CHANGED (leerlus-bewijs/AC-21, ADR 0109): was `/duplicaat/i`; AGENTS.md now says "close" instead of "close as
    // duplicate" (the owner, 2026-11-24). The reference to 0101 and "update" stay.
    expect(line).toContain('(create, update, close)');
    expect(line).toMatch(/\bupdate\b/i);
  });

  test('leerlus-bewijs/AC-15: app-naslag.md refers to 0101', () => {
    expect(reference).toContain('0101');
  });

  // CHANGED (issue-leerpunt/AC-1, R-TEST-02): the four allow rules are gone; was that nieuwe-app.md names them at the fork.
  test('leerlus-bewijs/AC-15: app-naslag.md says a fork changes template.repository and names no gh issue rule', () => {
    const line = lineWith(reference, 'A fork of the template changes `template.repository`');
    expect(line).toContain('pnpm issue:leerpunt');
    expectAbsent(reference, /Bash\(gh issue/, {
      recognizes: ['Bash(gh issue create --repo <repo> *)'],
      allows: ['pnpm issue:leerpunt'],
    });
  });
});

// Spec leerlus-bewijs AC-17 (skill text), AC-18 and AC-21, ADR 0109.
// CHANGED (issue-leerpunt/AC-8, R-TEST-02): the MCP route is gone. state_reason and the permission prompt were about that
// route; the close reasons are now proven by test/scripts/issue-leerpunt.test.ts, the owner actions stay below (AC-18).
describe('leerlus-bewijs/AC-17 deliver lesson step: closing in the cloud', () => {
  // CHANGED (retro/AC-14): what closing does is on the card; step 8 keeps what is for the owner.
  test('leerlus-bewijs/AC-17: close-resolved closes as completed, and never as not planned by the agent', () => {
    expect(row('Close a lesson as resolved')).toContain('closed as completed');
    expect(step).toMatch(/Not planned[\s\S]{0,80}owner/);
  });
});

describe('leerlus-bewijs/AC-18 deliver lesson step: resolved on main, with a reference', () => {
  // CHANGED (retro/AC-14): the ADR number stands in R-WORK-13.
  test('leerlus-bewijs/AC-18: names the outcome "opgelost op main" and ADR 0109', () => {
    expect(step).toContain('opgelost op main');
    expect(rWork13()).toContain('0109');
  });

  // CHANGED (issue-leerpunt/AC-8, R-TEST-02): one script form posts the comment and closes; was three `gh issue` commands.
  // CHANGED (retro/AC-14): read from the card row.
  test('leerlus-bewijs/AC-18: names close-resolved, which posts `opgelost: ` and closes as completed', () => {
    const form = row('Close a lesson as resolved');
    expect(form).toContain("pnpm issue:leerpunt close-resolved <nr> '#<nr>'");
    expect(form).toContain('`opgelost: <reference>`');
  });

  // CHANGED (english-conversion-rulebook/AC-18): English fragments; was 'commit-SHA' and 'komma'.
  // CHANGED (issue-leerpunt): one reference per call, an ADR by its path; was a comma-separated list with `ADR <nnnn>`.
  // CHANGED (retro/AC-14): the reference forms are on the card row.
  test.each([
    ["'#<nr>'", "'#<nr>'"],
    ['docs/template/adr/<NNNN>-<slug>.md', 'docs/template/adr/<NNNN>-<slug>.md'],
    ['commit SHA', '40-character SHA'],
  ])('leerlus-bewijs/AC-18: names the reference forms (%s)', (...[, fragment]) => {
    expect(row('Close a lesson as resolved')).toContain(fragment);
  });

  test('leerlus-bewijs/AC-18: every reference must be valid; otherwise no closing but deels', () => {
    // CHANGED (english-conversion-rulebook/AC-18): English key words; was elke verwijzing … geldig and ongeldig … deels.
    // CHANGED (retro/AC-14): the wording of the shorter step.
    expect(step).toMatch(/without a valid\s+reference `deels`/);
  });

  test('leerlus-bewijs/AC-18: not planned, outdated and reopening stay with the owner', () => {
    // CHANGED (english-conversion-rulebook/AC-18): English key words; was /achterhaald/, /heropen/ and /eigenaar/.
    expect(step).toMatch(/Not planned, outdated, reopening and other labels are for the owner/);
  });

  test.each(['R-ROL-12', 'R-SEC-09', 'R-WERK-13'])(
    'leerlus-bewijs/AC-18: framework %s names closing as resolved with a reference and ADR 0109',
    (id) => {
      // CHANGED (english-conversion-expand/AC-30): the rulebook id is resolved through ruleId
      const line = lineWith(framework, `**${ruleId(id)}**`);
      expect(line.length).toBeGreaterThan(0);
      expect(line).toContain('0109');
      // CHANGED (english-conversion-rulebook/AC-21): the framework line is English; was /opgelost/i and /verwijzing/i
      // (R-WERK-13 keeps the parsed comment `opgelost: <verwijzing>` in a code span)
      expect(line).toMatch(/\bresolved\b/i);
      expect(line).toMatch(/\breference\b|<verwijzing>/i);
    },
  );
});

describe('leerlus-bewijs/AC-21 AGENTS.md: close instead of close as a duplicate', () => {
  test('leerlus-bewijs/AC-21: the rule on external services names "a lesson issue (create, update, close)"', () => {
    // CHANGED (english-conversion-rulebook/AC-11): AGENTS.md is English; was 'Externe diensten via hun CLI' and
    // 'een leerpunt-issue (aanmaken, bijwerken, sluiten)'
    const line = lineWith(agents, 'External services via their CLI');
    expect(line).toContain('a lesson issue (create, update, close)');
    expect(line).toContain('0101');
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
