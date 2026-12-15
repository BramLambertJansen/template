import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

// Spec leerlus-bewijs AC-12, ADR 0101 point 5. Beside the allow rule for `gh issue create`
// (test/rails/leerpunt-settings.test.ts) .claude/settings.json holds exactly three rules, with <repo> literally
// `template.repository` from .claude/gates.json:
//
//   Bash(gh issue comment --repo <repo> *)   Bash(gh issue edit --repo <repo> *)   Bash(gh issue close --repo <repo> *)
//
// So the form is `gh issue <actie> --repo <repo> <nr> …`; with `-R`, another repo or without a repo no rule covers the
// command.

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
const ACTIES = ['comment', 'edit', 'close'] as const;
const regel = (actie: string) => `Bash(gh issue ${actie} --repo ${REPO} *)`;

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

describe('settings: allow rules for updating and closing lessons', () => {
  test('leerlus-bewijs/AC-12: gates.json has a template.repository', () => {
    expect(REPO).toMatch(/^[\w.-]+\/[\w.-]+$/);
  });

  test.each(ACTIES)('leerlus-bewijs/AC-12: exactly one allow rule for gh issue %s, in the exact form', (actie) => {
    expect(allow.filter((rule) => rule === regel(actie))).toStrictEqual([regel(actie)]);
    expect(allow.filter((rule) => rule.includes(`gh issue ${actie}`))).toStrictEqual([regel(actie)]);
  });

  test('leerlus-bewijs/AC-12: the existing rule for gh issue create stays beside the three new ones', () => {
    expect(allow).toContain(`Bash(gh issue create --repo ${REPO} --label leerpunt *)`);
    expect(allow.filter((rule) => /gh issue (create|comment|edit|close)/.test(rule))).toHaveLength(4);
  });

  test.each([
    { naam: 'comment', command: `gh issue comment --repo ${REPO} 5 --body-file f.md` },
    { naam: 'edit', command: `gh issue edit --repo ${REPO} 5 --title Title` },
    { naam: 'close', command: `gh issue close --repo ${REPO} 5 --duplicate-of 3` },
  ])('leerlus-bewijs/AC-12: the right form of $naam falls under exactly that one rule', ({ naam, command }) => {
    expect(coveredBy(command)).toStrictEqual([regel(naam)]);
  });

  test.each(
    ACTIES.flatMap((actie) => [
      { naam: `${actie}: with -R instead of --repo`, command: `gh issue ${actie} -R ${REPO} 5` },
      { naam: `${actie}: another repo`, command: `gh issue ${actie} --repo someone/else 5` },
      { naam: `${actie}: without a repo`, command: `gh issue ${actie} 5` },
      { naam: `${actie}: number before --repo`, command: `gh issue ${actie} 5 --repo ${REPO}` },
      { naam: `${actie}: --repo= with an equals sign`, command: `gh issue ${actie} --repo=${REPO} 5` },
    ]),
  )('leerlus-bewijs/AC-12: $naam falls under no allow rule at all', ({ command }) => {
    expect(allow.length).toBeGreaterThan(0);
    expect(coveredBy(command)).toStrictEqual([]);
  });

  test.each(['reopen', 'delete', 'transfer', 'lock', 'unlock', 'pin', 'unpin', 'develop'])(
    'leerlus-bewijs/AC-12: gh issue %s falls under no allow rule at all, not even with the right repo',
    (actie) => {
      expect(coveredBy(`gh issue ${actie} --repo ${REPO} 5`)).toStrictEqual([]);
    },
  );

  test('leerlus-bewijs/AC-12: no broader rule (gh *, gh issue *) covers a writing command', () => {
    expect(allow.filter((rule) => /^Bash\(gh( issue)?( \*|:\*)\)$/.test(rule))).toStrictEqual([]);
  });
});

// Spec leerlus-bewijs AC-19, ADR 0109 point 3: `.claude/settings.json` does not change; the existing rule for gh issue
// close also covers `--reason completed`, beside `--duplicate-of`. Regression lock, already green now.
describe('settings: closing as resolved (AC-19)', () => {
  test.each([
    { naam: '--reason completed', command: `gh issue close --repo ${REPO} 5 --reason completed` },
    { naam: '--duplicate-of', command: `gh issue close --repo ${REPO} 5 --duplicate-of 3` },
  ])('leerlus-bewijs/AC-19: close $naam falls under exactly the one close rule', ({ command }) => {
    expect(coveredBy(command)).toStrictEqual([regel('close')]);
  });

  test('leerlus-bewijs/AC-19: close --reason completed with -R or without a repo falls under no allow rule at all', () => {
    expect(coveredBy(`gh issue close -R ${REPO} 5 --reason completed`)).toStrictEqual([]);
    expect(coveredBy('gh issue close 5 --reason completed')).toStrictEqual([]);
  });

  test('leerlus-bewijs/AC-19: exactly four gh issue rules (create, comment, edit, close)', () => {
    expect(allow.filter((rule) => rule.includes('gh issue '))).toHaveLength(4);
  });
});
