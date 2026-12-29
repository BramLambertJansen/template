import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

// Spec leerlus-bewijs AC-12, ADR 0101 point 5, as revised by spec issue-leerpunt (ADR 0120 point 8): the role gate refuses
// the `gh issue` forms and a lesson runs as `pnpm issue:leerpunt`. So the three allow rules (and the one for create,
// test/rails/leerpunt-settings.test.ts) are gone and no allow rule covers a `gh issue` command.
// CHANGED (issue-leerpunt/AC-1, R-TEST-02): was exactly one allow rule per `comment`, `edit` and `close`.

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function child(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null) return undefined;
  return Object.entries(value).find(([name]) => name === key)?.[1];
}

const settings: unknown = JSON.parse(readFileSync('.claude/settings.json', 'utf8'));
const gates: unknown = JSON.parse(readFileSync('.claude/gates.json', 'utf8'));
const allow = strings(child(child(settings, 'permissions'), 'allow'));
const REPO = String(child(child(gates, 'template'), 'repository'));
const ACTIONS = ['comment', 'edit', 'close'] as const;

/** Bash permission rule as a regex: `*` is any text, a closing `:*` is a prefix (old form). */
function matcher(rule: string): RegExp | null {
  const body = /^Bash\((.*)\)$/s.exec(rule)?.[1];
  if (body === undefined) return null;
  const prefix = body.endsWith(':*');
  const pattern = (prefix ? body.slice(0, -2) : body)
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${pattern}${prefix ? '(?:\\s.*)?' : ''}$`, 's');
}

const coveredBy = (command: string): string[] => allow.filter((rule) => matcher(rule)?.test(command) === true);

describe('settings: no allow rules for updating and closing lessons', () => {
  test('leerlus-bewijs/AC-12: gates.json has a template.repository', () => {
    expect(REPO).toMatch(/^[\w.-]+\/[\w.-]+$/);
  });

  test.each(ACTIONS)('leerlus-bewijs/AC-12: no allow rule for gh issue %s', (action) => {
    expect(allow.length).toBeGreaterThan(0);
    expect(allow.filter((rule) => rule.includes(`gh issue ${action}`))).toStrictEqual([]);
  });

  test.each([
    { name: 'comment', command: `gh issue comment --repo ${REPO} 5 --body-file f.md` },
    { name: 'edit', command: `gh issue edit --repo ${REPO} 5 --title Title` },
    { name: 'close', command: `gh issue close --repo ${REPO} 5 --duplicate-of 3` },
  ])('leerlus-bewijs/AC-12: the old lesson form of $naam falls under no allow rule', ({ command }) => {
    expect(coveredBy(command)).toStrictEqual([]);
  });

  test.each(
    ACTIONS.flatMap((action) => [
      { name: `${action}: with -R instead of --repo`, command: `gh issue ${action} -R ${REPO} 5` },
      { name: `${action}: another repo`, command: `gh issue ${action} --repo someone/else 5` },
      { name: `${action}: without a repo`, command: `gh issue ${action} 5` },
      { name: `${action}: number before --repo`, command: `gh issue ${action} 5 --repo ${REPO}` },
      { name: `${action}: --repo= with an equals sign`, command: `gh issue ${action} --repo=${REPO} 5` },
    ]),
  )('leerlus-bewijs/AC-12: $naam falls under no allow rule at all', ({ command }) => {
    expect(allow.length).toBeGreaterThan(0);
    expect(coveredBy(command)).toStrictEqual([]);
  });

  test.each(['reopen', 'delete', 'transfer', 'lock', 'unlock', 'pin', 'unpin', 'develop'])(
    'leerlus-bewijs/AC-12: gh issue %s falls under no allow rule at all, not even with the right repo',
    (action) => {
      expect(coveredBy(`gh issue ${action} --repo ${REPO} 5`)).toStrictEqual([]);
    },
  );

  test('leerlus-bewijs/AC-12: no broader rule (gh *, gh issue *) covers a writing command', () => {
    expect(allow.filter((rule) => /^Bash\(gh( issue)?( \*|:\*)\)$/.test(rule))).toStrictEqual([]);
  });
});

// Spec leerlus-bewijs AC-19, ADR 0109 point 3, revised by spec issue-leerpunt: closing as resolved is
// `pnpm issue:leerpunt close-resolved`, so no allow rule covers a `gh issue close`.
// CHANGED (issue-leerpunt/AC-1, R-TEST-02): was one close rule covering `--reason completed` and `--duplicate-of`.
describe('settings: closing as resolved (AC-19)', () => {
  test.each([
    { name: '--reason completed', command: `gh issue close --repo ${REPO} 5 --reason completed` },
    { name: '--duplicate-of', command: `gh issue close --repo ${REPO} 5 --duplicate-of 3` },
  ])('leerlus-bewijs/AC-19: close $naam falls under no allow rule', ({ command }) => {
    expect(coveredBy(command)).toStrictEqual([]);
  });

  test('leerlus-bewijs/AC-19: close --reason completed with -R or without a repo falls under no allow rule at all', () => {
    expect(coveredBy(`gh issue close -R ${REPO} 5 --reason completed`)).toStrictEqual([]);
    expect(coveredBy('gh issue close 5 --reason completed')).toStrictEqual([]);
  });

  test('leerlus-bewijs/AC-19: no gh issue rule at all', () => {
    expect(allow.filter((rule) => rule.includes('gh issue '))).toStrictEqual([]);
  });
});
