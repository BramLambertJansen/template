import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { plan } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { expectAbsent } from '../support/absence';

// Ticket 80: one skill for writing tests. The titles are the criteria of the brief in the PR.
const ROOT = path.join(import.meta.dirname, '../..');
const SKILL = '.claude/skills/tdd/SKILL.md';
const AGENTS = ['developer', 'tester'].flatMap((role) => [
  `.claude/agents/${role}.md`,
  `starter/.claude/agents/${role}.md`,
]);

/** '' for a missing file, so that the test fails on its assertion and not on reading. */
function read(file: string): string {
  const full = path.join(ROOT, file);
  return existsSync(full) ? readFileSync(full, 'utf8') : '';
}

describe('skill tdd', () => {
  test('the agent files of developer and tester in both trees point to the skill tdd by its path', () => {
    expect(AGENTS.filter((file) => !read(file).includes(`\`${SKILL}\``))).toStrictEqual([]);
  });

  test('the starter gets the skill tdd unchanged and its CLAUDE.md lists it', () => {
    if (!inTemplate(ROOT)) return;

    const { copy, overlay, classes } = plan(ROOT);

    expect(copy).toContain(SKILL);
    expect(classes.get(SKILL)).toBe('kit');
    expect(overlay.map(({ to }) => to)).not.toContain(SKILL);
    expect(read('starter/CLAUDE.kit.md')).toContain('`tdd`');
  });

  test('the test rules that moved stand in the skill tdd and no longer in those four agent files', () => {
    const skill = read(SKILL);
    for (const term of ['absence assertion', 'failed setup', 'trivial assertion']) expect(skill).toContain(term);
    for (const file of AGENTS) {
      const text = read(file);
      expectAbsent(text, /absence assertion/i, { recognizes: ['lay every absence assertion beside'] });
      expectAbsent(text, /not on an import/i, { recognizes: ['fail on an assertion, not on an import or type error'] });
      expectAbsent(text, /trivial assertion/i, { recognizes: ['(no empty or trivial assertion)'] });
    }
  });

  // Owner decision of 25 December 2026 (D39 revised): the parts are there. Only the safety rules are tested on what they say (R-TEST-02).
  const section = (name: string): string => read(SKILL).split(`\n## ${name}\n`)[1]?.split('\n## ')[0] ?? '';
  const breakStep = (): string => section('See it fail').match(/^5\. .*$/m)?.[0] ?? '';

  test('the skill tdd has a step after green in which whoever built the code breaks it and sees a test fail', () => {
    for (const term of ['all is green', 'break every condition', 'must fail', 'missing test', 'green again'])
      expect(breakStep()).toContain(term);
  });

  test('the skill tdd keeps the break step away from a role that writes only tests', () => {
    expect(breakStep()).toMatch(/^5\. Built it yourself: /);
  });

  test('the skill tdd takes a condition out only when it protects nothing, breaks a guard on files only in the cage, and never restores code with git', () => {
    expect(breakStep()).toMatch(/take it out only when it protects nothing/);
    expect(breakStep()).toMatch(/deleted or overwritten: only in the cage/);
    expect(breakStep()).toMatch(/Put the code back with an edit, never with git/);
  });

  test('the report of the skill tdd has a place for the breaks, what stayed green and what could not be shown', () => {
    for (const term of ['step 5', 'stayed green', 'could not show']) expect(section('Report')).toContain(term);
  });
});
