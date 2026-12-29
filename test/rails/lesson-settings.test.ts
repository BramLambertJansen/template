import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

// Spec leerlus (docs/specs/leerlus.md) AC-8, ADR 0059 point 3, as revised by spec issue-leerpunt (ADR 0120 point 8): the
// role gate refuses the `gh issue` forms and a lesson runs as `pnpm issue:leerpunt`, outside the sandbox and allowed by
// the role gate. So no allow rule of .claude/settings.json covers a `gh issue` command any more.
// CHANGED (issue-leerpunt/AC-1, R-TEST-02): was exactly one allow rule
// `Bash(gh issue create --repo <template.repository> --label leerpunt *)`.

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
const repoValue = child(child(gates, 'template'), 'repository');
const REPO = String(repoValue);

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

describe('settings: no allow rule for gh issue', () => {
  test('template-repo/AC-11: .claude/gates.json has a template.repository, the target of the lesson script', () => {
    expect(REPO).toMatch(/^[\w.-]+\/[\w.-]+$/);
  });

  test('leerlus/AC-8 and issue-leerpunt/AC-1: no allow rule names gh issue', () => {
    expect(allow.length).toBeGreaterThan(0);
    expect(allow.filter((rule) => rule.includes('gh issue'))).toStrictEqual([]);
  });

  test.each([
    {
      name: 'the old lesson form',
      command: `gh issue create --repo ${REPO} --label leerpunt --title "Lesson: x" --body y`,
    },
    { name: 'without repo and label', command: 'gh issue create --title x --body y' },
    { name: 'another repo', command: 'gh issue create --repo someone/else --label leerpunt --title x' },
    { name: 'another label', command: `gh issue create --repo ${REPO} --label bug --title x` },
    { name: '-R instead of --repo', command: `gh issue create -R ${REPO} --label leerpunt --title x` },
    { name: 'label before repo', command: `gh issue create --label leerpunt --repo ${REPO} --title x` },
  ])('leerlus/AC-8: $name falls under no allow rule at all', ({ command }) => {
    expect(allow.length).toBeGreaterThan(0);
    expect(coveredBy(command)).toStrictEqual([]);
  });
});
