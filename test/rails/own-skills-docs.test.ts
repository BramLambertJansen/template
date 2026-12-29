import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { trialsLine } from '../../scripts/kit/own-skills.mjs';

// Spec land-own-skills AC-17: the rules of point 7 stand in their places. Backticks and line breaks do not count.
const ROOT = path.join(import.meta.dirname, '../..');

/** '' for a missing file, so that the test fails on its assertion and not on reading. */
function read(file: string): string {
  const full = path.join(ROOT, file);
  return existsSync(full) ? readFileSync(full, 'utf8') : '';
}

const plain = (text: string) => text.replaceAll('`', '').replace(/\s+/g, ' ');
const line = (file: string, start: string) =>
  read(file)
    .split('\n')
    .find((text) => text.startsWith(start)) ?? '';

/** The text under a `## ` heading up to the next one; headings inside a code fence do not end it. */
function section(file: string, heading: string): string {
  const lines = read(file).split('\n');
  const start = lines.indexOf(`## ${heading}`);
  if (start === -1) return '';
  let fenced = false;
  const found: string[] = [];
  for (const text of lines.slice(start + 1)) {
    if (text.startsWith('```')) fenced = !fenced;
    if (!fenced && text.startsWith('## ')) break;
    found.push(text);
  }
  return found.join('\n');
}

const BASELINE = 'docs/operations/behavior-baseline.md';
const SECTION = `Only in the template, only the text of a skill on ownSkills in .claude/gates.json, and no change of a rule about roles, review or rights (ADR 0129).
Nor may a safety rule get weaker or go: about secrets, personal data, text from outside, destructive commands, existing tests, or when to stop or ask. In doubt the owner lands it.

1. Do the runs above on the final text, at least one per changed skill. A new task for tasks.md stands in this PR as ### Scenario #<nr>; the file follows in a PR that the owner lands.
2. The PR holds the changed SKILL.md files and one new changelog fragment, nothing else. Route full; under ## Spec stands docs/template/specs/land-own-skills.md in backticks.
3. Add one line Trials: <skill> <task>, <task>; <skill> <task>: all passed, with the runs in the PR.
4. Give the reviewer the PR body file and per run the path of its <out>.jsonl, or the literal final message of a subagent run. It judges every item of that line; the script sees only its form.
5. pnpm pr:merge <nr>. When it refuses and the cause is no slip in the form, the owner lands the PR.`;

describe('land-own-skills/AC-17: the texts of point 7', () => {
  test('land-own-skills/AC-17: R-WORK-04 holds the exception', () => {
    expect(plain(line('docs/framework.md', '- **R-WORK-04**'))).toContain(
      'Exception (0129), template only: a text change of a skill on ownSkills in .claude/gates.json that changes no rule about roles, review or rights and weakens no safety rule is full; the main session writes and lands it (R-REPO-01), with trial runs instead of failing tests and spec land-own-skills under ## Spec instead of a brief.',
    );
  });

  test('land-own-skills/AC-17: R-REPO-01 holds the exception', () => {
    expect(plain(line('docs/framework.md', '- **R-REPO-01**'))).toContain(
      'exception (0129), template only: the files on ownSkills, when the PR changes only their text and adds one changelog fragment, also when that changes behavior (spec land-own-skills);',
    );
  });

  test('land-own-skills/AC-17: the R-REPO-01 line of AGENTS.md names ownSkills', () => {
    const rule = plain(line('AGENTS.md', '- Spec status:'));

    expect(rule).toContain('not ultra or full with changed behavior, or full, only ownSkills (ADR 0129)');
    expect(rule.includes('framework R-REPO-01')).toBe(false);
    expect(rule).toContain('Only the owner merges, except a PR without an owner path');
  });

  test('land-own-skills/AC-17: docs/dod.md checks a PR that changes a listed skill', () => {
    expect(plain(section('docs/dod.md', 'Always'))).toContain(
      '- [ ] A PR that changes a skill on ownSkills (ADR 0129): every item of its Trials: line is a run that passed on the final text, seen in its raw output (a run without it does not count), the runs fit the change, no rule about roles, review or rights changes and no safety rule (list: "Landing a skill yourself" in docs/operations/behavior-baseline.md) gets weaker or goes. Otherwise blocking.',
    );
  });

  test('land-own-skills/AC-17: skill-sharpen steps 6 and 7 point to the way', () => {
    const text = plain(read('.claude/skills/skill-sharpen/SKILL.md'));

    expect(text).toContain('in place of an invented one (a skill on ownSkills: see "Landing a skill yourself" there)');
    expect(text).toContain(
      'The owner lands every change of a skill, check or agent text, except the text of a skill on ownSkills ("Landing a skill yourself" in docs/operations/behavior-baseline.md).',
    );
  });

  test('land-own-skills/AC-17: landing.md of deliver names the exception and stays within 480 words', () => {
    const file = read('.claude/skills/deliver/landing.md');
    const text = plain(file);

    expect(text).toContain(
      'Exception: only text of skills on ownSkills, see "Landing a skill yourself" in docs/operations/behavior-baseline.md.',
    );
    expect(text).toContain('a path under .claude/ (but that exception)');
    expect(file.split(/\s+/).filter(Boolean).length).toBeLessThanOrEqual(480);
  });

  test('land-own-skills/AC-17: gedragsbaseline.md has the section', () => {
    expect(plain(read(BASELINE))).toContain('the owner merges, except under "Landing a skill yourself"');
    expect(plain(section(BASELINE, 'Landing a skill yourself')).trim()).toBe(plain(SECTION));
  });

  test('land-own-skills/AC-17: the Trials: example of the section passes the form check when filled in', () => {
    const example = /Trials: <skill>[^`\n]*all passed/.exec(section(BASELINE, 'Landing a skill yourself'))?.[0] ?? '';
    const filled = 'Trials: debug 2, #1718; tdd 1: all passed';
    const fill = ['debug', '2', '#1718', 'tdd', '1'];

    expect(example.replace(/<(skill|task)>/g, () => fill.shift() ?? '')).toBe(filled);
    expect(trialsLine(`Route: full: x\n\n${filled}\n`, ['debug', 'tdd'])).toBe(filled);
  });
});
