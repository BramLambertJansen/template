import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

// Spec leerlus (docs/specs/leerlus.md) AC-8, ADR 0059 point 3. Exact form of the allow rule in .claude/settings.json:
//
//   "Bash(gh issue create --repo <template.repository> --label leerpunt *)"
//
// with <template.repository> literally the value from .claude/gates.json. No other allow rule may cover a
// `gh issue create` (also not `Bash(gh *)`, `Bash(gh issue *)` or the old form `Bash(gh issue create:*)`).
// CHANGED (template-repo AC-11, R-TEST-02: the spec names this file): the allow rule names `template.repository`;
// formerly `onderhoud.repository`, in an app the constant TEMPLATE_REPOSITORY that is withdrawn. Settings read no
// configuration, so the rule stays literal; this test binds it to the key.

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
const RULE = `Bash(gh issue create --repo ${REPO} --label leerpunt *)`;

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

describe('settings: allow rule for lessons', () => {
  test('template-repo/AC-11: .claude/gates.json has a template.repository to which the allow rule is bound', () => {
    expect(repoValue).toEqual(expect.any(String));
    expect(allow).toContain(`Bash(gh issue create --repo ${String(repoValue)} --label leerpunt *)`);
  });

  test('leerlus/AC-8 and template-repo/AC-11: exactly one allow rule in the exact form, with the repo from template.repository', () => {
    expect(REPO).toMatch(/^[\w.-]+\/[\w.-]+$/);
    expect(allow.filter((rule) => rule === RULE)).toStrictEqual([RULE]);
    expect(allow.filter((rule) => rule.includes('gh issue create'))).toStrictEqual([RULE]);
  });

  test('leerlus/AC-8: the right form falls only under that rule', () => {
    expect(coveredBy(`gh issue create --repo ${REPO} --label leerpunt --title "Lesson: x" --body y`)).toStrictEqual([
      RULE,
    ]);
  });

  test.each([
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
