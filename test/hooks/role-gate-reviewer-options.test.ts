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
function run(command: string, agent = 'reviewer') {
  const decision = decide(
    { tool_name: 'Bash', tool_input: { command }, agent_type: agent },
    { root: ROOT, cwd: ROOT, config, read: () => null, committed: () => false, isDir: () => false, branch: 'feat/x' },
  );
  return { ...decision, deny: withoutReplacedIssue(decision.deny) };
}

function verdict(command: string, agent = 'reviewer'): 'allow' | 'ask' | 'deny' {
  const decision = run(command, agent);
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
    'pnpm test:unit test/hooks/role-gate-git-config.test.ts',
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
    { command: 'git status --ignored=matching', options: ['--short', '--porcelain', '--branch'] },
    { command: 'gh issue view 1 --web', options: ['--comments', '--json <value>', '--jq <value>'] },
    { command: 'git log --format=%H', options: ['--oneline', '-n <value>', '--grep <value>'] },
    { command: 'pnpm test:unit -u', options: ['no options'] },
  ])('$command', ({ command, options }) => {
    const message = run(command).deny.join('\n');
    for (const option of options) expect(message).toContain(option);
  });
});

const RANGE = "'1111111111111111111111111111111111111111..2222222222222222222222222222222222222222'";
const DIFF = 'git diff --no-ext-diff --no-color -M --relative';
const DIFF_BASE = `${DIFF} ${RANGE}`;
const OPTION_LIST_REFUSAL = [expect.stringContaining('only with:')];

describe.each(['reviewer', 'claude-security:scan-researcher'])(
  'reviewer-opties/AC-6: the fixed git diff form of %s',
  (agent) => {
    test.each([
      DIFF_BASE,
      `${DIFF} --stat ${RANGE}`,
      `${DIFF_BASE} -- db src docs`,
      `${DIFF} --stat ${RANGE} -- db src docs`,
      `git diff --no-ext-diff --no-color -M --name-only --relative ${RANGE}`,
    ])('reviewer-opties/AC-6 allowed: %s', (command) => {
      expect({ verdict: verdict(command, agent), deny: run(command, agent).deny }).toEqual({
        verdict: 'allow',
        deny: [],
      });
    });
  },
);

describe('reviewer-opties/AC-7: what stays refused next to the fixed git diff form', () => {
  test('reviewer-opties/AC-7 base: the form without an added option is allowed', () => {
    expect(verdict(DIFF_BASE)).toBe('allow');
    expect(verdict(DIFF_BASE.replace('git diff', `git -C '${ROOT}' diff`))).toBe('allow');
  });

  test.each([
    '-M50%',
    '-Mx',
    '--relative=src',
    '--ext-diff',
    '--textconv',
    '--no-index',
    '-C',
    '--output=x',
    '--output x',
  ])('reviewer-opties/AC-7 refused: %s before the range', (option) => {
    // `--output` is also refused for every role; leave that reason out, so the option list has to refuse it itself.
    const deny = run(`${DIFF} ${option} ${RANGE}`).deny.filter(
      (reason) => !reason.startsWith('git diff --output writes a file'),
    );
    expect(deny).toEqual(OPTION_LIST_REFUSAL);
  });

  // The edge cases of the spec table: forms the plugin can send that stay refused.
  test.each([
    // CHANGED (reviewer-opties/AC-9, R-TEST-02): the row `-- ':(literal)src/x.ts'` went; AC-9 now allows it.
    // One unlisted option per row, so that a second one does not hide the first.
    `git -C '${ROOT}' diff --no-textconv --no-ext-diff --no-color -M --relative ${RANGE}`,
    `git -C '${ROOT}' diff --submodule=short --no-ext-diff --no-color -M --relative ${RANGE}`,
    'git show --first-parent HEAD',
  ])('reviewer-opties/AC-7 edge case refused: %s', (command) => {
    expect(run(command).deny).toEqual(OPTION_LIST_REFUSAL);
  });
});

describe('reviewer-opties/AC-8: the three bare flags are for git diff alone', () => {
  test.each(['git log HEAD', 'git show HEAD'])('reviewer-opties/AC-8 base allowed: %s', (command) => {
    expect(verdict(command)).toBe('allow');
  });

  test.each([
    'git log --no-ext-diff HEAD',
    'git log -M HEAD',
    'git log --relative HEAD',
    'git show --no-ext-diff HEAD',
    'git show -M HEAD',
    'git show --relative HEAD',
  ])('reviewer-opties/AC-8 refused: %s', (command) => {
    expect(run(command).deny).toEqual(OPTION_LIST_REFUSAL);
  });
});

const LITERAL = "':(literal)src/x.ts'";
const LITERAL_DIFF = `${DIFF_BASE} -- ${LITERAL}`;
const LITERAL_25 = Array.from({ length: 25 }, (_, index) => `':(literal)src/x${String(index + 1)}.ts'`).join(' ');

describe.each(['reviewer', 'claude-security:scan-researcher'])(
  'reviewer-opties/AC-9: literal paths in the git diff form of %s',
  (agent) => {
    test.each([
      LITERAL_DIFF,
      `${DIFF_BASE} -- ${LITERAL_25}`,
      `${DIFF_BASE} -- ${LITERAL} src/y.ts`,
      `${DIFF_BASE} -- src/y.ts ${LITERAL}`,
      LITERAL_DIFF.replace('git diff', `git -C '${ROOT}' diff`),
    ])('reviewer-opties/AC-9 allowed: %s', (command) => {
      expect({ verdict: verdict(command, agent), deny: run(command, agent).deny }).toEqual({
        verdict: 'allow',
        deny: [],
      });
    });
  },
);

describe('reviewer-opties/AC-10: what stays refused after -- next to a literal path', () => {
  test('reviewer-opties/AC-10 base: the form with one literal path is allowed', () => {
    expect({ verdict: verdict(LITERAL_DIFF), deny: run(LITERAL_DIFF).deny }).toEqual({ verdict: 'allow', deny: [] });
  });

  const words = [
    // Nothing or no path inside the repository after the prefix.
    "':(literal)'",
    "':(literal)/etc/passwd'",
    "':(literal)../x'",
    "':(literal)src/../../x'",
    "':(literal)~/x'",
    // An option, a `:` or a wildcard after the prefix.
    "':(literal)-x'",
    "':(literal):/src'",
    "':(literal)src/*.ts'",
    // A character that a plain path may not have either.
    "':(literal)src/a b.ts'",
    // The prefix twice, or another long pathspec magic.
    "':(literal):(literal)src'",
    "':(literal,icase)src'",
    "':(exclude)src'",
    "':(glob)src'",
    "':(top)src'",
    // The prefix not at the start.
    "'src/:(literal)x.ts'",
    // The short exclusion.
    "':!src'",
  ];
  const rows = words.flatMap((word) => [
    { place: 'alone', command: `${DIFF_BASE} -- ${word}`, word },
    { place: 'last', command: `${LITERAL_DIFF} ${word}`, word },
  ]);

  test('reviewer-opties/AC-10 edge case refused: a folder named gh, by the text rule for gh', () => {
    const plain = `${DIFF_BASE} -- docs/gh/x.md`;
    expect(run(plain).deny).toEqual([]);
    expect(run(`${DIFF_BASE} -- ':(literal)docs/gh/x.md'`).deny).toEqual([
      expect.stringContaining('one direct gh read command'),
    ]);
  });

  test.each(rows)('reviewer-opties/AC-10 refused: $word $place after --', ({ command }) => {
    const deny = run(command).deny;
    expect(deny).toEqual(OPTION_LIST_REFUSAL);
    expect(deny.join('\n')).toContain(':(literal)');
  });
});

describe('reviewer-opties/AC-11: the literal prefix is only for git diff after --', () => {
  const PATH_REFUSAL = [expect.stringContaining('a path or glob stays inside the repo')];

  test.each([
    { before: 'git diff', after: '', refusal: OPTION_LIST_REFUSAL },
    { before: 'git diff', after: ' -- src', refusal: OPTION_LIST_REFUSAL },
    { before: 'git log --', after: '', refusal: OPTION_LIST_REFUSAL },
    { before: 'git show --', after: '', refusal: OPTION_LIST_REFUSAL },
    { before: 'git status --', after: '', refusal: OPTION_LIST_REFUSAL },
    { before: 'git ls-files --', after: '', refusal: PATH_REFUSAL },
    { before: 'git grep -n -F -e x --', after: '', refusal: PATH_REFUSAL },
    { before: 'pnpm test:unit --', after: '', refusal: OPTION_LIST_REFUSAL },
  ])(`reviewer-opties/AC-11: $before ':(literal)src/x.ts'$after`, ({ before, after, refusal }) => {
    const plain = `${before} src/x.ts${after}`;
    expect({ verdict: verdict(plain), deny: run(plain).deny }).toEqual({ verdict: 'allow', deny: [] });
    expect(run(`${before} ${LITERAL}${after}`).deny).toEqual(refusal);
  });
});
