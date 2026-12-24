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
});
