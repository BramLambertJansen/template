import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

// Text checks on the skill `security-review` and its frontmatter. This does not prove that `context: fork` is enforced
// at runtime; it pins that the skill names the reviewer agent and names the targeted checkpoints.
// The write-free tool set of the reviewer is already in test/hooks/agents.test.ts.
const SKILL = '.claude/skills/security-review/SKILL.md';
const skill = existsSync(SKILL) ? readFileSync(SKILL, 'utf8') : '';
// Clauses (separated by ; or .), so that a point with several claims is tested per claim.
const parts = skill.split(/[;.\n]/);

// Local on purpose: test files import nothing from each other, so the same short parser as in agents.test.ts.
function frontmatter(text: string): Record<string, string> {
  const block = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1] ?? '';
  return Object.fromEntries(
    block
      .split('\n')
      .map((line) => /^([\w-]+):\s*(.*)$/.exec(line))
      .filter((match) => match !== null)
      .map((match) => [match[1] ?? '', match[2] ?? '']),
  );
}

describe('skill security-review: frontmatter', () => {
  test('names the reviewer agent with context fork', () => {
    const meta = frontmatter(skill);

    expect([meta['context'], meta['agent']]).toStrictEqual(['fork', 'reviewer']);
  });

  test('the named agent has a file in .claude/agents', () => {
    const named = frontmatter(skill)['agent'] ?? '';

    expect(existsSync(`.claude/agents/${named}.md`)).toBe(true);
  });
});

describe('skill security-review: checkpoints', () => {
  test('keeps the seven existing points', () => {
    for (const nummer of [1, 2, 3, 4, 5, 6, 7]) {
      expect(skill).toMatch(new RegExp(`^${String(nummer)}\\. `, 'm'));
    }
  });

  test.each([
    ['MFA and session strength (point 8)', ['MFA_REQUIRED', 'SESSION_FRESH_SECONDS']],
    ['IDOR (point 9)', ['IDOR']],
    ['audit (point 10)', ['ctx.audit', 'app.audit_account_action']],
    ['rate limits (point 11)', ['duur']],
    ['token flows (point 12)', ['EMAIL_CHANGE_TTL_SECONDS', 'limits.ts']],
  ])('names %s', (_onderwerp, termen) => {
    for (const term of termen) {
      expect(skill).toContain(term);
    }
  });

  // GEWIJZIGD (english-conversion-rulebook/AC-16): the skill is English; the same claim in English key words.
  test('english-conversion-rulebook/AC-16: one-time is with invitation or reset, not with the email change', () => {
    const eenmalig = parts.filter((part) => /one-time/i.test(part));

    expect(eenmalig.length).toBeGreaterThan(0);
    for (const part of eenmalig) {
      expect(part).toMatch(/invitation|reset/i);
      expect(part).not.toMatch(/e-?mail change/i);
    }
  });

  // GEWIJZIGD (english-conversion-rulebook/AC-16): the skill is English; the same claim in English key words.
  test('english-conversion-rulebook/AC-16: the email change is named as reusable within the TTL', () => {
    const regel = parts.find((part) => /e-?mail change/i.test(part)) ?? '';

    expect(regel).toMatch(/reusable/i);
  });
});
