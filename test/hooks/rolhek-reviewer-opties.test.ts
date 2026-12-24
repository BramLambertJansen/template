import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { withoutReplacedIssue } from '../support/replaced-issue.ts';

// The reviewer commands (pnpm checks, git diff|log|show|status, gh pr view|diff|checks, facts) had only a
// fixed head; every option was allowed. So the reviewer could write (`--outputFile`, `-u`) or load another config.
// Now the same fixed option list as the read list of rolhek-lezen/AC-1 (review 2026-11-02, R1).
const ROOT = '/repo';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));

// CHANGED (issue-leerpunt/AC-1, R-TEST-02): `gh issue` reads are replaced forms. The cases are about the reviewer's
// option lists, so they judge the other rules of the gate; a case does not pass on the replacement alone.
function run(command: string) {
  const decision = decide(
    { tool_name: 'Bash', tool_input: { command }, agent_type: 'reviewer' },
    { root: ROOT, cwd: ROOT, config, read: () => null, committed: () => false, isDir: () => false, branch: 'feat/x' },
  );
  return { ...decision, deny: withoutReplacedIssue(decision.deny) };
}

function verdict(command: string): 'allow' | 'ask' | 'deny' {
  const decision = run(command);
  if (decision.deny.length > 0) return 'deny';
  return decision.ask.length > 0 ? 'ask' : 'allow';
}

describe('reviewer-opties/AC-1 to AC-3: fixed options', () => {
  test.each([
    'pnpm test:unit --reporter=json --outputFile=src/core/api/env.ts',
    'pnpm test:unit --outputFile src/x.ts',
    'pnpm test:unit -u',
    'pnpm test:e2e --update-snapshots',
    'pnpm test:unit --config /tmp/x.config.ts',
    'pnpm check:docs-drift --fix',
    'pnpm testx',
    'git diff --ext-diff',
    'git log --format=%H',
    'git show --textconv HEAD',
    'git status --ignored=matching',
    // github-route/AC-16 (R-TEST-02): `gh pr` reads are refused as a whole, so `gh issue` carries the option cases.
    'gh issue view 1 --json body --jq env',
    'gh issue view 1 --web',
    'gh issue view 1 -R other/repo',
    'gh issue view 1 --color always',
    'gh issue list --watch',
    'node scripts/kit/feiten.mjs --eval x',
    // reviewer-opties/AC-3: paths stay inside the repository (implicit git diff --no-index).
    'git diff /dev/null .env',
    'git diff ~/.config/gh/hosts.yml /dev/null',
    'git diff -- /etc/passwd',
    'git show HEAD:../x',
    'git diff ../buiten',
    'git ls-files -- ../x',
    'gh issue view https://github.com/o/r/issues/1',
    'gh issue view https://github.com/o/r/issues/1 --json body',
    // reviewer-opties/AC-2: pnpm passes everything after -- to the script; a script can read that as an option.
    'pnpm test:unit -- --outputFile x',
    'pnpm test:unit -- -u',
    'pnpm check:new-resource -- --bewaar',
  ])('refused: %s', (command) => {
    expect(verdict(command)).toBe('deny');
  });
});

describe('reviewer-opties/AC-4: the ordinary review stays allowed', () => {
  test.each([
    'pnpm test:unit',
    'pnpm test:unit test/hooks/rolhek-git-config.test.ts',
    'pnpm gate:fast',
    'pnpm check:docs-drift',
    'git diff origin/main...HEAD',
    'git diff --stat origin/main...HEAD',
    'git diff --name-only origin/main...HEAD -- src',
    'git log --oneline -n 20',
    'git log -5',
    'git log --stat origin/main..HEAD',
    'git show HEAD:docs/framework.md',
    'git diff HEAD~1',
    'git show HEAD^:docs/framework.md',
    'pnpm test:unit -- test/hooks',
    'git show --stat HEAD',
    'git status --short',
    'git status',
    'node scripts/kit/feiten.mjs gates specs fase',
    'node scripts/kit/feiten.mjs hoofdstuk 8',
    'node scripts/kit/feiten.mjs adr --alle',
  ])('allowed: %s', (command) => {
    expect(verdict(command)).toBe('allow');
  });
});

describe('reviewer-opties/AC-5: the refusal names the allowed options', () => {
  test.each([
    { command: 'git status --ignored=matching', opties: ['--short', '--porcelain', '--branch'] },
    { command: 'gh issue view 1 --web', opties: ['--comments', '--json <value>', '--jq <value>'] },
    { command: 'git log --format=%H', opties: ['--oneline', '-n <value>', '--grep <value>'] },
    { command: 'pnpm test:unit -u', opties: ['no options'] },
  ])('$command', ({ command, opties }) => {
    const melding = run(command).deny.join('\n');
    for (const optie of opties) expect(melding).toContain(optie);
  });
});
