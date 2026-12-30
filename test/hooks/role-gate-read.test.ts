import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { roleGateContext } from '../../rails/hooks/lib/role-gate-context.mjs';
import { decide as gate, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { onlyReplacedIssue, withoutReplacedIssue } from '../support/replaced-issue.ts';
import { recipeRows } from '../../scripts/kit/recipes.mjs';
import { GIT_ENV } from '../support/git-env.ts';

// docs/specs/rolhek-lezen.md: the reviewer reads with a small list of commands and options (AC-1, AC-3, AC-4); `git diff
// --output` and `git grep -O` are closed for every role (AC-2); other roles do not change otherwise (AC-5).
const ctx = {
  root: '/repo',
  cwd: '/repo',
  config: loadConfig(readFileSync('.claude/gates.json', 'utf8')),
  read: () => null,
  committed: () => false,
  isDir: () => false,
  branch: 'feat/x',
};

type Verdict = 'allow' | 'ask' | 'deny' | 'context';

// CHANGED (issue-leerpunt/AC-1, R-TEST-02): `gh issue` reads are replaced forms, refused for every role. The cases below
// that use them are about the reviewer's option lists, quoting and pipes, so they judge the other rules of the gate.
const decide: typeof gate = (...args) => {
  const decision = gate(...args);
  return { ...decision, deny: withoutReplacedIssue(decision.deny) };
};

const bashPayload = (command: string, role?: string) => ({
  tool_name: 'Bash',
  tool_input: { command },
  ...(role === undefined ? {} : { agent_type: role }),
});

function run(command: string, role?: string) {
  return decide(bashPayload(command, role), ctx);
}

function verdict(command: string, role?: string): Verdict {
  const decision = run(command, role);
  if (decision.deny.length > 0) return 'deny';
  if (decision.ask.length > 0) return 'ask';
  return decision.context.length > 0 ? 'context' : 'allow';
}

const REVIEWER = 'reviewer';

describe('rolhek-lezen/AC-1: the read list of the reviewer', () => {
  test.each([
    // git ls-files: flagless, paths after `--`
    'git ls-files',
    'git ls-files -- src/api/server.ts',
    'git ls-files -- src docs',
    // gh issue view <nr>: flag --comments, with value --json, --jq
    'gh issue view 5',
    'gh issue view 5 --comments',
    'gh issue view 5 --json title,body',
    'gh issue view 5 --jq .title',
    'gh issue view 5 --comments --json body --jq .body',
    // gh issue list: with value --label --state --limit --json --jq
    'gh issue list',
    'gh issue list --label bug --state open --limit 10',
    'gh issue list --json number,title --jq .title',
    // an option with a value always takes the next word as its value, also when it starts with `-` (pflag)
    'gh issue list --label --web',
    'gh issue view 5 --json -x',
    // github-route/AC-16 (R-TEST-02): `gh run` and `gh pr` reads are refused for every role (asserted in
    // role-gate-github-route-replaced.test.ts). Cases below that test option parsing use `gh issue` or `gh api`.
    // pnpm reading-path: flag --json, with value --ref
    'pnpm reading-path',
    'pnpm reading-path --json',
    'pnpm reading-path --ref origin/main',
    'pnpm reading-path --json --ref origin/main',
    // pnpm metrics: flags --json --pr-tabel --trend --help, with value --branch --sessie (--schaduw is gone: spec schaduwmodus-weg)
    'pnpm metrics',
    'pnpm metrics --json',
    'pnpm metrics --pr-tabel',
    'pnpm metrics --trend',
    'pnpm metrics --help',
    'pnpm metrics --branch feat/x',
    'pnpm metrics --sessie abc-123',
    'pnpm metrics --json --branch claude/rolhek-lezen --sessie s_01:x',
  ])('allowed: %s', (command) => {
    expect(verdict(command, REVIEWER)).toBe('allow');
  });

  // CHANGED (spec schaduwmodus-weg, owner approval 2026-12-20): schaduwmodus/AC-20 allowed --schaduw; shadow mode is gone,
  // so the read form no longer holds the flag.
  test('schaduwmodus-weg/AC-6: the reviewer may no longer run pnpm metrics --schaduw; pnpm metrics --json stays allowed', () => {
    for (const command of [
      'pnpm metrics --schaduw',
      'pnpm metrics --schaduw --json',
      'pnpm metrics --schaduw --branch feat/x',
    ])
      expect(verdict(command, REVIEWER), command).toBe('deny');
    expect(verdict('pnpm metrics --json', REVIEWER)).toBe('allow');
  });

  test('english-conversion-tools/AC-8: the reviewer may run pnpm check:language as a read form', () => {
    expect(verdict('pnpm check:language', REVIEWER)).toBe('allow');
  });

  test('english-conversion-tools/AC-14: the reviewer may run pnpm check:invariance with a range and its flags as a read form', () => {
    for (const command of [
      'pnpm check:invariance origin/main..HEAD',
      'pnpm check:invariance origin/main..HEAD --require-trailer',
      'pnpm check:invariance origin/main..HEAD --one-kind',
    ])
      expect(verdict(command, REVIEWER), command).toBe('allow');
  });

  test('english-conversion-identifiers/AC-43: the reviewer may run pnpm check:invariance with --names', () => {
    for (const command of [
      'pnpm check:invariance origin/main..HEAD --names',
      'pnpm check:invariance origin/main..HEAD --require-trailer --one-kind --names',
    ])
      expect(verdict(command, REVIEWER), command).toBe('allow');
  });

  test('english-conversion-tools/AC-14: the reviewer may not run pnpm check:invariance with a second range, --output or --', () => {
    for (const command of [
      'pnpm check:invariance a..b c..d',
      'pnpm check:invariance origin/main..HEAD --output x',
      'pnpm check:invariance origin/main..HEAD -- x',
    ])
      expect(verdict(command, REVIEWER), command).toBe('deny');
  });

  // Every case has a base from the table above that passes without the deviation.
  test.each([
    // --web, -R/--repo and gh api stay closed
    { name: 'issue view --web', command: 'gh issue view 5 --web', base: 'gh issue view 5' },
    { name: 'issue view -w', command: 'gh issue view 5 -w', base: 'gh issue view 5' },
    {
      name: '--comments has no value',
      command: 'gh issue view 5 --comments --web',
      base: 'gh issue view 5 --comments',
    },
    { name: 'a flag has no value', command: 'gh issue view 1 --comments -x', base: 'gh issue view 1 --comments' },
    { name: 'view --web', command: 'gh issue view 1 --web', base: 'gh issue view 1' },
    { name: 'issue list --web', command: 'gh issue list --web', base: 'gh issue list' },
    {
      name: 'list --web after a value',
      command: 'gh issue list --state open --web',
      base: 'gh issue list --state open',
    },
    { name: 'issue view -R', command: 'gh issue view 5 -R o/r', base: 'gh issue view 5' },
    { name: 'issue view --repo', command: 'gh issue view 5 --repo o/r', base: 'gh issue view 5' },
    { name: 'issue list --repo=', command: 'gh issue list --repo=o/r', base: 'gh issue list' },
    { name: 'view -R before the action', command: 'gh -R o/r issue view 1', base: 'gh issue view 1' },
    { name: 'list --repo', command: 'gh issue list --repo o/r', base: 'gh issue list' },
    { name: 'gh api (read)', command: 'gh api repos/o/r/issues/5', base: 'gh issue view 5' },
    {
      name: 'gh api (runs)',
      command: 'gh api repos/o/r/actions/runs/1',
      base: 'gh api "repos/{owner}/{repo}/actions/runs/1"',
    },
    // other actions of the same groups
    { name: 'issue create', command: 'gh issue create --title x', base: 'gh issue list' },
    { name: 'issue comment', command: 'gh issue comment 5', base: 'gh issue view 5' },
    { name: 'issue close', command: 'gh issue close 5', base: 'gh issue view 5' },
    { name: 'run rerun', command: 'gh run rerun 1', base: 'gh issue view 1' },
    { name: 'run download', command: 'gh run download 1', base: 'gh issue view 1' },
    { name: 'run cancel', command: 'gh run cancel 1', base: 'gh issue view 1' },
    // --jq only with paths: no jq functions such as env (tokens from the environment)
    { name: '--jq env', command: 'gh issue view 5 --jq env', base: 'gh issue view 5 --jq .title' },
    { name: '--jq .x,env', command: 'gh issue view 1 --jq .x,env', base: 'gh issue view 1 --jq .x,.y' },
    { name: '--jq without a dot', command: 'gh issue list --jq length', base: 'gh issue list --jq .title' },
    // attached values and clusters are not in the list
    { name: '--json=…', command: 'gh issue view 5 --json=title', base: 'gh issue view 5 --json title' },
    { name: '--limit=…', command: 'gh issue list --limit=5', base: 'gh issue list --limit 5' },
    { name: 'short -L5', command: 'gh issue list -L5', base: 'gh issue list --limit 5' },
    { name: 'short -l', command: 'gh issue list -l bug', base: 'gh issue list --label bug' },
    { name: 'short -s', command: 'gh issue list -s open', base: 'gh issue list --state open' },
    { name: 'short -q', command: 'gh issue view 1 -q .x', base: 'gh issue view 1 --jq .x' },
    { name: 'view -v', command: 'gh issue view 1 -v', base: 'gh issue view 1' },
    { name: 'view --exit-status', command: 'gh issue view 1 --exit-status', base: 'gh issue view 1' },
    { name: 'view --attempt', command: 'gh issue view 1 --attempt 2', base: 'gh issue view 1' },
    // `--search` is in the list since AC-16; an expanded value stays closed.
    {
      name: 'issue list --search with an expanded value',
      command: 'gh issue list --search "$X"',
      base: 'gh issue list --search x',
    },
    { name: 'leespad --ref=…', command: 'pnpm reading-path --ref=main', base: 'pnpm reading-path --ref main' },
    { name: 'leespad unknown flag', command: 'pnpm reading-path --write', base: 'pnpm reading-path' },
    { name: 'meting --branch=…', command: 'pnpm metrics --branch=x', base: 'pnpm metrics --branch x' },
    { name: 'meting unknown flag', command: 'pnpm metrics --write', base: 'pnpm metrics' },
    { name: 'meting cluster', command: 'pnpm metrics -jh', base: 'pnpm metrics --json' },
    { name: 'pnpm option before the script', command: 'pnpm -s metrics --json', base: 'pnpm metrics --json' },
    { name: 'pnpm run metrics', command: 'pnpm run metrics --json', base: 'pnpm metrics --json' },
    // git ls-files is flagless
    { name: 'ls-files -o', command: 'git ls-files -o', base: 'git ls-files' },
    { name: 'ls-files --others', command: 'git ls-files --others', base: 'git ls-files' },
    { name: 'ls-files -z', command: 'git ls-files -z', base: 'git ls-files' },
    { name: 'ls-files --format=…', command: 'git ls-files --format=x', base: 'git ls-files' },
    { name: 'ls-files -C3', command: 'git ls-files -C3', base: 'git ls-files' },
    { name: 'ls-files -efoo', command: 'git ls-files -efoo', base: 'git ls-files' },
    { name: 'ls-files -nOvim', command: 'git ls-files -nOvim', base: 'git ls-files' },
    { name: 'git option before ls-files', command: 'git -C /tmp ls-files', base: 'git ls-files' },
    // values with characters with which the shell of pnpm can run something
    { name: 'value with $', command: "pnpm metrics --branch '$(touch x)'", base: 'pnpm metrics --branch x' },
    { name: 'value with backtick', command: "pnpm metrics --sessie '`id`'", base: 'pnpm metrics --sessie x' },
    { name: 'value with ;', command: "pnpm metrics --branch 'a;touch x'", base: 'pnpm metrics --branch x' },
    { name: 'value with space', command: "pnpm reading-path --ref 'a b'", base: 'pnpm reading-path --ref x' },
    {
      name: 'value with single quote',
      command: `pnpm metrics --sessie "a'b"`,
      base: 'pnpm metrics --sessie x',
    },
    { name: 'value with double quote', command: `pnpm reading-path --ref 'a"b'`, base: 'pnpm reading-path --ref x' },
    { name: 'gh value with space', command: "gh issue list --label 'a b'", base: 'gh issue list --label x' },
    { name: 'gh value with $', command: "gh issue view 1 --jq '$x'", base: 'gh issue view 1 --jq .x' },
    // a second command or a redirection
    // CHANGED (issue-leerpunt/AC-1, R-TEST-02): `gh issue view` is replaced; a `gh api` read carries the case.
    {
      name: 'second command',
      command: 'gh api "repos/{owner}/{repo}/pulls/5"; touch a',
      base: 'gh api "repos/{owner}/{repo}/pulls/5"',
    },
    {
      name: 'redirection',
      command: 'gh api "repos/{owner}/{repo}/pulls/1" > log.txt',
      base: 'gh api "repos/{owner}/{repo}/pulls/1"',
    },
    {
      name: 'pipe to a non-reader',
      command: 'gh api "repos/{owner}/{repo}/pulls/1" | node',
      base: 'gh api "repos/{owner}/{repo}/pulls/1"',
    },
  ])('$name → deny', ({ command, base }) => {
    expect(verdict(base, REVIEWER)).toBe('allow');
    expect(verdict(command, REVIEWER)).toBe('deny');
  });

  // Edge cases: the refusal of git blame, wc and pipes points to a route that works (AC-10, at the bottom).

  test('git show <ref>:<path> stays allowed', () => {
    expect(verdict('git show HEAD:src/api/server.ts', REVIEWER)).toBe('allow');
  });

  test.each([
    { command: '/usr/bin/env gh issue view 5', base: 'gh issue view 5' },
    { command: './env git ls-files', base: 'git ls-files' },
    { command: 'gh issue view $N', base: 'gh issue view 5' },
    { command: 'pnpm metrics --branch $B', base: 'pnpm metrics --branch x' },
  ])('path wrapper or expanded argument: $command → deny', ({ command, base }) => {
    expect(verdict(base, REVIEWER)).toBe('allow');
    expect(verdict(command, REVIEWER)).toBe('deny');
  });
});

const ALL_ROLES: readonly (string | undefined)[] = [undefined, 'developer', 'tester', 'architect', 'reviewer'];
const roleName = (role: string | undefined) => role ?? 'main session';

describe('rolhek-lezen/AC-2: git diff|log|show --output and git grep -O for every role', () => {
  const OUTPUT = [
    { command: 'git diff --output out.txt', base: 'git diff' },
    { command: 'git diff --output=out.txt', base: 'git diff' },
    { command: 'git diff --outp=out.txt', base: 'git diff' },
    { command: 'git diff --outpu out.txt', base: 'git diff' },
    { command: 'git diff HEAD --output=/tmp/x.patch', base: 'git diff HEAD' },
    { command: 'git log --output out.txt', base: 'git log' },
    { command: 'git log -p --output=out.txt', base: 'git log -p' },
    { command: 'git log --outp=out.txt', base: 'git log' },
    { command: 'git show --output out.txt', base: 'git show' },
    { command: 'git show HEAD --output=out.txt', base: 'git show HEAD' },
    { command: 'git show --outp=out.txt', base: 'git show' },
  ];
  const GREP = [
    'git grep -O foo',
    'git grep -Ovim foo',
    'git grep -nOvim foo',
    'git grep -iO foo',
    'git grep --open-files foo',
    'git grep --open-files-in-pager foo',
    'git grep --open-files-in-pager=vim foo',
    'git grep --open foo',
  ];
  // The same family writes with --output; format-patch with -o/--output-directory/--output.
  const FAMILY = [
    'git diff-tree --output=out.txt HEAD',
    'git diff-index --output=out.txt HEAD',
    'git diff-files --output=out.txt',
    'git range-diff --output=out.txt a...b',
    'git whatchanged --output=out.txt',
    'git format-patch -o out HEAD~1',
    'git format-patch -oout HEAD~1',
    'git format-patch -ko out -1',
    'git reflog show --output=out.txt',
    'git stash show -p --output=out.txt',
    'git format-patch --output-directory out HEAD~1',
    'git format-patch --output=x.patch HEAD~1',
  ];
  // False positives: AC-2 may not refuse these.
  const NO_WRITE_OPTION = [
    'git log --oneline',
    'git diff --output-indicator-new=x',
    // no write option; refused for the reviewer as an attached value (AC-6, own negative case below)
    'git grep -eFOO',
  ];
  // AC-6: `-e <patroon>` is allowed for every role, also for the reviewer; `-e -O` searches the text `-O`.
  const GREP_PATTERN = ['git grep -e FOO', 'git grep -e -O'];

  describe.each(ALL_ROLES.map((role) => ({ role, name: roleName(role) })))('$name', ({ role }) => {
    test.each(FAMILY)('%s → deny', (command) => {
      expect(verdict(command, role)).toBe('deny');
    });
    if (role !== REVIEWER)
      test.each(NO_WRITE_OPTION)('%s → not refused', (command) => {
        expect(verdict(command, role)).not.toBe('deny');
      });
    test.each(GREP_PATTERN)('%s → not refused', (command) => {
      expect(verdict(command, role)).not.toBe('deny');
    });
    // `-eFOO` is no write option, but the reviewer allows no attached value (AC-6): own negative case.
    test('git grep -eFOO → deny for the reviewer, base -e FOO passes', () => {
      if (role === REVIEWER) {
        expect(verdict('git grep -e FOO', role)).toBe('allow');
        expect(verdict('git grep -eFOO', role)).toBe('deny');
      } else {
        expect(verdict('git grep -eFOO', role)).not.toBe('deny');
      }
    });
    test.each(OUTPUT)('$command → deny', ({ command, base }) => {
      expect(verdict(base, role)).not.toBe('deny');
      expect(verdict(command, role)).toBe('deny');
    });
    test.each(GREP)('%s → deny', (command) => {
      expect(verdict('git grep foo', role)).not.toBe('deny');
      expect(verdict(command, role)).toBe('deny');
    });
  });
});

describe('rolhek-lezen/AC-3: refusal message and unchanged read commands', () => {
  test.each([
    { command: 'gh issue view 5 --web', options: ['--comments', '--json', '--jq'] },
    { command: 'gh issue list --web', options: ['--label', '--state', '--limit', '--json', '--jq'] },
    { command: 'pnpm reading-path --write', options: ['--json', '--ref'] },
    {
      command: 'pnpm metrics --write',
      options: ['--json', '--pr-tabel', '--trend', '--help', '--branch', '--sessie'], // CHANGED: no --schaduw (spec schaduwmodus-weg)
    },
  ])('$command: the refusal names the allowed options', ({ command, options }) => {
    const message = run(command, REVIEWER).deny.join('\n');
    for (const option of options) expect(message).toContain(option);
  });

  test.each([
    'git diff',
    'git diff --stat',
    'git diff origin/main...HEAD -- src',
    'git log --oneline -5',
    'git show HEAD',
    'git status --short',
    'node scripts/kit/facts.mjs gates specs fase',
    // leesbudget/AC-9: reviewer.md prescribes `facts.mjs hoofdstuk`, ADR 0064 point 2.
    'node scripts/kit/facts.mjs hoofdstuk 9',
  ])('stays allowed for the reviewer: %s', (command) => {
    expect(verdict(command, REVIEWER)).toBe('allow');
  });
});

describe('rolhek-lezen/AC-4: no variable before a command of the reviewer', () => {
  const BASE = [
    'git ls-files',
    'git diff',
    'git log',
    'git show HEAD',
    'git status',
    'gh issue view 5',
    'gh issue list',
    'gh api "repos/{owner}/{repo}/pulls/1"',
    'pnpm reading-path',
    'pnpm metrics --json',
    'node scripts/kit/facts.mjs fase',
  ];
  const VARIABLES = ['METING_GH=/tmp/x', 'GIT_EXTERNAL_DIFF=/tmp/x', 'NODE_OPTIONS=--require=/tmp/x.js'];
  const CASES = BASE.flatMap((base) =>
    VARIABLES.flatMap((variable) => [
      { base, command: `${variable} ${base}` },
      { base, command: `env ${variable} ${base}` },
    ]),
  );

  test.each(CASES)('$command → deny', ({ base, command }) => {
    expect(verdict(base, REVIEWER)).toBe('allow');
    expect(verdict(command, REVIEWER)).toBe('deny');
  });

  test('LC_ALL=C git status → deny (base git status passes)', () => {
    expect(verdict('git status', REVIEWER)).toBe('allow');
    expect(verdict('LC_ALL=C git status', REVIEWER)).toBe('deny');
  });
});

describe('rolhek-lezen/AC-5: main session, developer and tester unchanged outside AC-2', () => {
  const READING = ['git ls-files', 'git ls-files -o', 'git ls-files -- src'];
  describe.each([undefined, 'developer', 'tester'].map((role) => ({ role, name: roleName(role) })))(
    '$name',
    ({ role }) => {
      test.each(READING)('%s → allow as now', (command) => {
        expect(verdict(command, role)).toBe('allow');
      });

      // CHANGED (issue-leerpunt/AC-1, R-TEST-02): the `gh issue` reads of this list are refused now.
      test.each([
        'gh issue view 5',
        'gh issue view 5 --comments',
        'gh issue list --state open',
        'gh issue view 5 --web',
      ])('%s → refused by the replacement only', (command) => {
        expect(onlyReplacedIssue(gate(bashPayload(command, role), ctx).deny)).toBe(true);
      });
    },
  );
});

// docs/specs/rolhek-lezen.md AC-6 to AC-10 (ADR 0087): the reviewer searches with `git grep` and `git ls-files` with
// a glob.
function decideIn(command: string, cwd: string, role = REVIEWER) {
  return decide({ tool_name: 'Bash', tool_input: { command }, agent_type: role }, { ...ctx, cwd });
}
function verdictIn(command: string, cwd: string): Verdict {
  const d = decideIn(command, cwd);
  if (d.deny.length > 0) return 'deny';
  return d.ask.length > 0 ? 'ask' : 'allow';
}
const message = (command: string) => run(command, REVIEWER).deny.join('\n');

describe('rolhek-lezen/AC-6 and rolhek-lezen/AC-7: git grep for the reviewer', () => {
  test.each([
    // every flag separately
    ...['-n', '-i', '-w', '-v', '-l', '-L', '-c', '--count', '-h', '-F', '-E', '-I'].map((v) => `git grep ${v} foo`),
    'git grep foo',
    'git grep -n -i -w -F foo',
    // value options
    'git grep -e foo',
    'git grep -e foo -e bar',
    'git grep -n -e foo -e bar -- src',
    'git grep -C 3 foo',
    'git grep -A 3 foo',
    'git grep -B 999 foo',
    'git grep -n -C 0 -A 1 -B 2 -e foo',
    // refs and paths
    'git grep -n foo origin/main -- docs',
    'git grep -n foo HEAD',
    'git grep -n -e foo HEAD~1 -- src docs',
    'git grep -n foo -- src/api/server.ts',
    // AC-7: patterns
    "git grep -n -F -e '7 dagen'",
    "git grep -n '7 dagen'",
    'git grep -n -e "foo(bar)"',
    "git grep -n -e '^## '",
    "git grep -n -E -e 'a|b'",
    "git grep -n -e 'a.*b'",
    "git grep -n -E -e '[0-9]+'",
    "git grep -n -e 'x$'",
    'git grep -e -O',
    'git grep -e --no-index',
    'git grep -n -e -O -- docs',
    "git grep -n -F -e '.git/hooks'",
  ])('allowed: %s', (command) => {
    expect(verdict(command, REVIEWER)).toBe('allow');
  });

  // Every case has the base `git grep -n -e x`, which passes.
  test.each([
    { name: '-O', command: 'git grep -n -e x -O' },
    { name: '--textconv', command: 'git grep -n -e x --textconv' },
    { name: '--no-index', command: 'git grep -n -e x --no-index' },
    { name: '--untracked', command: 'git grep -n -e x --untracked' },
    { name: '--no-exclude-standard', command: 'git grep -n -e x --no-exclude-standard' },
    { name: '--recurse-submodules', command: 'git grep -n -e x --recurse-submodules' },
    { name: '-f file', command: 'git grep -n -e x -f pat.txt' },
    { name: '-P', command: 'git grep -n -e x -P' },
    { name: '--threads 2', command: 'git grep -n -e x --threads 2' },
    { name: 'cluster -in', command: 'git grep -n -e x -in' },
    { name: 'attached value -C3', command: 'git grep -n -e x -C3' },
    { name: '--context=3', command: 'git grep -n -e x --context=3' },
    { name: '-C x', command: 'git grep -n -e x -C x' },
    { name: '-C 1000', command: 'git grep -n -e x -C 1000' },
    { name: '-A 1000', command: 'git grep -n -e x -A 1000' },
    { name: '-eFOO', command: 'git grep -n -eFOO' },
    { name: 'pathspec magic as a separate word', command: "git grep -n -e x ':/docs'" },
    { name: 'pathspec magic with !', command: "git grep -n -e x ':!docs'" },
    { name: 'pattern with newline', command: "git grep -n -e 'a\nb'" },
    { name: 'pattern with tab', command: "git grep -n -e 'a\tb'" },
    { name: 'expanded pattern', command: 'git grep -n -e "$X"' },
    { name: 'substitution', command: 'git grep -n -e "$(cat f)"' },
    { name: 'backtick', command: 'git grep -n -e "`id`"' },
    { name: 'global -c before grep', command: 'git -c core.pager=less grep -n -e x' },
    { name: 'global --no-pager', command: 'git --no-pager grep -n -e x' },
    { name: 'global -C before grep', command: 'git -C /tmp grep -n -e x' },
    { name: 'variable before the command', command: 'LC_ALL=C git grep -n -e x' },
    { name: 'pipe to a non-reader', command: 'git grep -n -e x | node' },
    { name: 'redirection', command: 'git grep -n -e x > out.txt' },
  ])('$name → deny', ({ command }) => {
    expect(verdict('git grep -n -e x', REVIEWER)).toBe('allow');
    expect(verdict(command, REVIEWER)).toBe('deny');
  });

  test('the refusal of an unknown option names the options of AC-6', () => {
    expect(verdict('git grep -n -e x', REVIEWER)).toBe('allow');
    const text = message('git grep -n -e x -P');
    for (const option of ['-n', '-i', '-C <n>', '-e']) expect(text).toContain(option);
    expect(text).toContain('control character');
  });

  // AC-7: an unquoted glob or brace character in a pattern or separate word is refused; the base with quotes passes.
  test.each(['git grep x*', 'git grep -e a?', 'git grep {a,b}', 'git grep -n -e x[ab]'])('%s → deny', (command) => {
    expect(verdict("git grep 'x*'", REVIEWER)).toBe('allow');
    expect(verdict(command, REVIEWER)).toBe('deny');
    expect(message(command)).toContain('only between single quotes');
  });

  // For the other roles git grep does not change.
  test.each([undefined, 'developer', 'tester'])('%s: git grep stays as now', (role) => {
    expect(verdict('git grep -n -e x', role)).not.toBe('deny');
    expect(verdict('git grep --no-index -e x', role)).not.toBe('deny');
  });

  // The safety net on a gh merge command as a pattern still applies, with a workaround base that passes. From AC-18
  // on, `git grep -e gh`, `-F -e 'api.github.com'` and `-F -e 'git credential'` go through (see the AC-18 block at the
  // bottom).
  test.each([{ command: "git grep -F -e 'gh pr merge'", base: "git grep -F -e 'merge'" }])(
    'safety net: $command → deny',
    ({ command, base }) => {
      expect(verdict(base, REVIEWER)).toBe('allow');
      expect(verdict(command, REVIEWER)).toBe('deny');
    },
  );
});

describe('rolhek-lezen/AC-8: globs with git ls-files and git grep', () => {
  test.each([
    "git ls-files -- '*.md'",
    "git ls-files -- 'docs/**'",
    "git ls-files '*.md'",
    "git ls-files 'docs/**'",
    "git ls-files -- '.claude/**'",
    "git ls-files -- 'src/?.ts' 'docs/[ab].md'",
    "git grep -n -e x -- 'src/*.ts'",
  ])('allowed: %s', (command) => {
    expect(verdict(command, REVIEWER)).toBe('allow');
  });

  test.each([
    { name: 'unquoted *.md', command: 'git ls-files -- *.md', base: 'git ls-files -- docs' },
    { name: ':!docs', command: "git ls-files -- ':!docs'", base: 'git ls-files -- docs' },
    { name: ':(attr:x)', command: "git ls-files -- ':(attr:x)'", base: 'git ls-files -- docs' },
    { name: '/*', command: "git ls-files -- '/*'", base: 'git ls-files -- docs' },
    { name: '~/*', command: "git ls-files -- '~/*'", base: 'git ls-files -- docs' },
    { name: '../*', command: "git ls-files -- '../*'", base: 'git ls-files -- docs' },
    { name: 'docs/../../*', command: "git ls-files -- 'docs/../../*'", base: 'git ls-files -- docs' },
    { name: ':!docs without --', command: "git ls-files ':!docs'", base: 'git ls-files docs' },
    { name: '/* without --', command: "git ls-files '/*'", base: 'git ls-files docs' },
    { name: '../* without --', command: "git ls-files '../*'", base: 'git ls-files docs' },
    { name: 'ls-files stays flagless', command: "git ls-files -z '*.md'", base: "git ls-files '*.md'" },
    { name: 'grep: :! after --', command: "git grep -n -e x -- ':!docs'", base: "git grep -n -e x -- 'src/*.ts'" },
    { name: 'grep: ../* after --', command: "git grep -n -e x -- '../*'", base: "git grep -n -e x -- 'src/*.ts'" },
    { name: 'grep: / after --', command: "git grep -n -e x -- '/etc/*'", base: "git grep -n -e x -- 'src/*.ts'" },
  ])('$name → deny', ({ command, base }) => {
    expect(verdict(base, REVIEWER)).toBe('allow');
    expect(verdict(command, REVIEWER)).toBe('deny');
  });

  test("unquoted glob: the message names git ls-files -- '*.md'", () => {
    expect(verdict('git ls-files -- docs', REVIEWER)).toBe('allow');
    expect(message('git ls-files -- *.md')).toContain("git ls-files -- '*.md'");
  });

  test('quoted glob in a command the role gate does not read with certainty: false positive with its own message', () => {
    expect(verdict("git grep -n -e '##' -- docs", REVIEWER)).toBe('allow');
    const text = message("git grep -n -e '## ' -- '*.md'");
    expect(text).toContain('leave the glob out or search in a directory (for example `-- docs`)');
    expect(text).not.toContain("-- '*.md'");
  });

  test("truly unquoted glob in such a command: the message names '*.md'", () => {
    const text = message("git grep -n -e '## ' -- *.md");
    expect(text).toContain("'*.md'");
    expect(text).not.toContain('leave the glob out');
  });
});

describe('rolhek-lezen/AC-9: git grep only with the working directory in the repo', () => {
  test.each(['/repo', '/repo/docs', '/repo/src/api'])('working directory %s → allow', (cwd) => {
    expect(verdictIn('git grep -n -e x', cwd)).toBe('allow');
  });

  test.each(['/tmp', '/', '/repo-elsewhere', '/home/someone'])(
    'working directory %s outside the repo → deny',
    (cwd) => {
      expect(verdictIn('git grep -n -e x', '/repo')).toBe('allow');
      expect(verdictIn('git grep -n -e x', cwd)).toBe('deny');
    },
  );

  test('working directory unknown after a cd to an expanded target → deny', () => {
    expect(verdictIn('git grep -n -e x', '/repo/docs')).toBe('allow');
    expect(verdictIn('cd "$X" && git grep -n -e x', '/repo/docs')).toBe('deny');
  });

  test('cd to outside the repo within the command → deny', () => {
    expect(verdictIn('git grep -n -e x', '/repo/docs')).toBe('allow');
    expect(verdictIn('cd /tmp && git grep -n -e x', '/repo/docs')).toBe('deny');
  });
});

describe('rolhek-lezen/AC-10: the refusal points to a route that works', () => {
  // From AC-11 on `wc -l x` and `git log | head` are allowed; the template check takes `git blame x` and `cat x` (spec
  // "Also affects" for AC-11 to AC-20).
  const REFUSED = ['git blame x', 'cat x'];
  const COMMAND = /^reviewer: read only \(`([^`]*)` is not allowed; framework §8\)/;

  // The template is the real refusal text with only the refused command replaced by `<commando>`.
  const template = (command: string) => {
    const text = run(command, REVIEWER).deny[0] ?? '';
    const found = COMMAND.exec(text)?.[1];
    return found === undefined ? text : text.replace(`\`${found}\``, '`<commando>`');
  };
  const terms = (text: string) =>
    [...text.matchAll(/`([^`]+)`/g)]
      .map((m) => m[1] ?? '')
      .filter((term) => term.includes('<tekst>') || term.includes('<glob>'));

  test('the refusal text of git blame and cat is one template with placeholders', () => {
    const first = template('git blame x');
    for (const command of REFUSED) expect(template(command)).toBe(first);
    for (const placeholder of ['<commando>', '<tekst>', '<glob>']) expect(first).toContain(placeholder);
    expect(first).toContain('use the Grep tool');
  });

  test('every term with <tekst> or <glob>, filled in with 7 dagen and *.md, gives allow for the reviewer', () => {
    const list = terms(template('git blame x'));
    expect(list.length).toBeGreaterThanOrEqual(3);
    for (const term of list) {
      expect(term).not.toContain('<commando>');
      const command = term.replaceAll('<tekst>', '7 dagen').replaceAll('<glob>', '*.md');
      expect(verdict(command, REVIEWER), command).toBe('allow');
    }
  });
});

// docs/template/specs/rolhek-lezen.md AC-11 to AC-20 (ADR 0099): the read list of the reviewer (and so of every unknown
// subagent) gets wider, writing stays closed. `ctx.followed(paden)` (AC-11) and `ctx.worktrees()` (AC-15) come from the
// hook entry; here they are stubs that count their calls. Assumption about the shape (the spec does not name it):
// `followed` gives a Set with the passed paths that count as a tracked regular file; `worktrees` gives the roots as a
// list.
const FOLLOWED = ['docs/framework.md', 'docs/a.md', 'docs/b.md', 'docs/gh', 'scripts/kit/pr-merge.mjs'];
const WORKTREES = (): string[] => ['/repo', '/wt/ander'];
const relative = (path: string) => (path.startsWith('/repo/') ? path.slice('/repo/'.length) : path);

function readContext(worktrees?: () => string[]) {
  const followedCalls: string[][] = [];
  const counter = { worktrees: 0 };
  const context = {
    ...ctx,
    followed: (paden: readonly string[]) => {
      followedCalls.push([...paden]);
      return new Set(paden.filter((path) => FOLLOWED.includes(relative(path))));
    },
    ...(worktrees === undefined
      ? {}
      : {
          worktrees: () => {
            counter.worktrees += 1;
            return worktrees();
          },
        }),
  };
  return { context, followedCalls, counter };
}
type ReadContext = ReturnType<typeof readContext>;

function resultOf(decision: ReturnType<typeof decide>): Verdict {
  if (decision.deny.length > 0) return 'deny';
  if (decision.ask.length > 0) return 'ask';
  return decision.context.length > 0 ? 'context' : 'allow';
}

// A throwing `decide` is an outcome of its own, so that a missing provision fails as an assertion.
function verdictRead(command: string, role: string | undefined, read: ReadContext = readContext()): Verdict | 'error' {
  const payload = { tool_name: 'Bash', tool_input: { command }, ...(role === undefined ? {} : { agent_type: role }) };
  try {
    return resultOf(decide(payload, read.context));
  } catch {
    return 'error';
  }
}

function messageRead(command: string, role: string, read: ReadContext = readContext()): string {
  return decide({ tool_name: 'Bash', tool_input: { command }, agent_type: role }, read.context).deny.join('\n');
}

interface Rejection {
  role: string | undefined;
  worktrees?: (() => string[]) | undefined;
}

// Every negative case has a base that passes first and differs from it by one word, option or character.
function rejection(base: string, command: string, { role, worktrees }: Rejection) {
  expect(verdictRead(base, role, readContext(worktrees)), `base: ${base}`).toBe('allow');
  expect(verdictRead(command, role, readContext(worktrees)), command).toBe('deny');
}

describe('rolhek-lezen/AC-11: wc, head, tail, sed and ls for the reviewer', () => {
  test.each([
    'wc -l docs/framework.md',
    'wc -lw docs/framework.md',
    'wc -w docs/framework.md',
    'wc -c docs/framework.md',
    'wc -m docs/framework.md',
    'wc -l docs/framework.md docs/a.md',
    'head -n 20 docs/framework.md',
    'head -20 docs/framework.md',
    'head -n 5 -- docs/framework.md',
    'head -n 1234567 docs/framework.md',
    'tail -n 5 docs/framework.md',
    'tail -n +5 docs/framework.md',
    'tail -5 docs/framework.md',
    "sed -n '1,20p' docs/framework.md",
    "sed -n '7p' docs/framework.md",
    "sed -n '$p' docs/framework.md",
    "sed -n '5,$p' docs/framework.md",
    "sed -n '1234567p' docs/framework.md",
    'ls -la docs',
    'ls -1 docs',
    'ls -lhtr docs src',
    'ls -1aAlhdrtSRF docs',
    'ls -la -- docs',
    // as a filter after a pipe (without a path)
    'git log | head -n 5',
    'git log | tail -n 5',
    'git ls-files | wc -l',
    "git log | sed -n '1,3p'",
  ])('rolhek-lezen/AC-11: allowed: %s', (command) => {
    expect(verdictRead(command, REVIEWER)).toBe('allow');
  });

  test.each([
    // sed: only `sed -n '<a>p'` or `sed -n '<a>,<b>p'`
    { command: "sed -i '1p' docs/framework.md", base: "sed -n '1p' docs/framework.md" },
    { command: "sed --in-place '1p' docs/framework.md", base: "sed -n '1p' docs/framework.md" },
    { command: "sed -ni '1p' docs/framework.md", base: "sed -n '1p' docs/framework.md" },
    { command: "sed -n '1w x' docs/framework.md", base: "sed -n '1p' docs/framework.md" },
    { command: "sed -n '1e touch x' docs/framework.md", base: "sed -n '1p' docs/framework.md" },
    { command: "sed -n 's/a/b/p' docs/framework.md", base: "sed -n '1p' docs/framework.md" },
    { command: "sed -e '1p' docs/framework.md", base: "sed -n '1p' docs/framework.md" },
    { command: 'sed -f s.sed docs/framework.md', base: "sed -n '1p' docs/framework.md" },
    { command: "sed -E '1p' docs/framework.md", base: "sed -n '1p' docs/framework.md" },
    { command: "sed '1p' docs/framework.md", base: "sed -n '1p' docs/framework.md" },
    { command: "sed -n '/x/p' docs/framework.md", base: "sed -n '1p' docs/framework.md" },
    { command: "sed -n '1p;2p' docs/framework.md", base: "sed -n '1p' docs/framework.md" },
    { command: "sed -n '12345678p' docs/framework.md", base: "sed -n '1234567p' docs/framework.md" },
    { command: "sed -n '1p' docs/framework.md -i", base: "sed -n '1p' docs/framework.md" },
    { command: "sed -n '1p' docs/framework.md --in-place", base: "sed -n '1p' docs/framework.md" },
    // tail
    { command: 'tail -f docs/framework.md', base: 'tail -n 5 docs/framework.md' },
    { command: 'tail -F docs/framework.md', base: 'tail -n 5 docs/framework.md' },
    { command: 'tail --pid 1 docs/framework.md', base: 'tail -n 5 docs/framework.md' },
    { command: 'tail -n 5 docs/framework.md -f', base: 'tail -n 5 docs/framework.md' },
    { command: 'tail -c 5 docs/framework.md', base: 'tail -n 5 docs/framework.md' },
    { command: 'tail -n x docs/framework.md', base: 'tail -n 5 docs/framework.md' },
    { command: 'tail -n 12345678 docs/framework.md', base: 'tail -n 1234567 docs/framework.md' },
    // wc
    { command: 'wc --files0-from=f', base: 'wc -l docs/framework.md' },
    { command: 'wc --lines docs/framework.md', base: 'wc -l docs/framework.md' },
    { command: 'wc -L docs/framework.md', base: 'wc -l docs/framework.md' },
    { command: 'wc -lx docs/framework.md', base: 'wc -lw docs/framework.md' },
    { command: 'wc -l docs/framework.md -c', base: 'wc -l docs/framework.md' },
    // head
    { command: 'head -c 5 docs/framework.md', base: 'head -n 5 docs/framework.md' },
    { command: 'head -n -5 docs/framework.md', base: 'head -n 5 docs/framework.md' },
    { command: 'head -n 5x docs/framework.md', base: 'head -n 5 docs/framework.md' },
    { command: 'head -n 12345678 docs/framework.md', base: 'head -n 1234567 docs/framework.md' },
    { command: 'head -n 5 docs/framework.md -v', base: 'head -n 5 docs/framework.md' },
    // ls
    { command: 'ls -la /', base: 'ls -la docs' },
    { command: 'ls -la ~', base: 'ls -la docs' },
    { command: 'ls -la ../x', base: 'ls -la docs' },
    { command: 'ls -la docs/../..', base: 'ls -la docs' },
    { command: 'ls --hyperlink docs', base: 'ls -la docs' },
    { command: 'ls -lax docs', base: 'ls -la docs' },
    { command: 'ls -la docs -x', base: 'ls -la docs' },
    { command: "ls -la '*.md'", base: 'ls -la docs' },
    { command: 'ls -la *.md', base: 'ls -la docs' },
    // a path that git does not track, or that is a glob or an expanded word
    { command: 'head -n 5 .env', base: 'head -n 5 docs/framework.md' },
    { command: 'wc -l .env.local', base: 'wc -l docs/framework.md' },
    { command: 'head -n 5 docs/onbekend.md', base: 'head -n 5 docs/framework.md' },
    { command: 'head -n 5 /etc/passwd', base: 'head -n 5 docs/framework.md' },
    { command: 'head -n 5 ~/.ssh/id_rsa', base: 'head -n 5 docs/framework.md' },
    { command: 'head -n 5 ../x', base: 'head -n 5 docs/framework.md' },
    { command: 'head docs/*.md', base: 'head docs/a.md' },
    { command: "head 'docs/*.md'", base: 'head docs/a.md' },
    { command: 'wc -l docs/*.md', base: 'wc -l docs/a.md' },
    { command: 'head -n 5 "$X"', base: 'head -n 5 docs/framework.md' },
    // as a filter: the same option rules, and a path must still be tracked
    { command: 'git log | head -c 5', base: 'git log | head -n 5' },
    { command: 'git log | tail -f', base: 'git log | tail -n 5' },
    { command: "git log | sed -n '1w x'", base: "git log | sed -n '1p'" },
    { command: 'git log | wc -x', base: 'git log | wc -l' },
    { command: 'git log | head -n 5 .env', base: 'git log | head -n 5' },
  ])('rolhek-lezen/AC-11: $command → deny', ({ command, base }) => {
    rejection(base, command, { role: REVIEWER });
  });

  test('rolhek-lezen/AC-11: ctx.followed is called once, with all path arguments of the command', () => {
    const read = readContext();
    expect(verdictRead('wc -l docs/framework.md && head -n 5 docs/a.md', REVIEWER, read)).toBe('allow');
    expect(read.followedCalls).toHaveLength(1);
    const paden = (read.followedCalls[0] ?? []).map(relative);
    expect(paden).toContain('docs/framework.md');
    expect(paden).toContain('docs/a.md');
    expect(paden).not.toContain('-l');
    expect(paden).not.toContain('-n');
  });

  test('rolhek-lezen/AC-11: without ctx.followed no path counts as tracked (fails closed)', () => {
    expect(verdictRead('head -n 5 docs/framework.md', REVIEWER)).toBe('allow');
    expect(verdict('head -n 5 docs/framework.md', REVIEWER)).toBe('deny');
  });
});

// The entry: `roleGateContext` builds the ctx of `rails/hooks/role-gate.mjs`. `followed` reads the index with one
// `git --literal-pathspecs ls-files -s -- <paden>`, after the realpath of each path.
describe('rolhek-lezen/AC-11: the hook entry reports only tracked regular files (ctx.followed)', () => {
  const dirs: string[] = [];

  function git(cwd: string, ...args: string[]) {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
    if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  }

  function write(dir: string, rel: string, content: string) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), content);
  }

  /** A repo with regular tracked files, tracked links to the outside and a link to an untracked `.env`. */
  function followedRepo(): string {
    const base = realpathSync(mkdtempSync(path.join(tmpdir(), 'rolhek-lezen-')));
    dirs.push(base);
    const dir = path.join(base, 'repo');
    const outside = path.join(base, 'outside');
    write(dir, '.claude/gates.json', readFileSync('.claude/gates.json', 'utf8'));
    write(dir, 'docs/framework.md', 'x\n');
    write(dir, 'docs/uitvoerbaar.sh', 'x\n');
    chmodSync(path.join(dir, 'docs/uitvoerbaar.sh'), 0o755);
    write(dir, '-dash.md', 'x\n');
    write(dir, 'mapl/f.md', 'x\n');
    write(dir, '.env', 'SECRET=1\n');
    write(dir, 'untracked.md', 'x\n');
    write(outside, 'id_rsa', 'key\n');
    write(outside, 'f.md', 'x\n');
    symlinkSync(path.join(outside, 'id_rsa'), path.join(dir, 'ssh-link'));
    symlinkSync('.env', path.join(dir, 'env-link'));
    git(dir, 'init', '-q', '-b', 'main');
    git(dir, 'add', '--', '.claude/gates.json', 'docs', '-dash.md', 'mapl', 'ssh-link', 'env-link');
    git(dir, 'commit', '-q', '-m', 'base');
    // The tracked `mapl/f.md` is in the index, but on disk the directory is a link to the outside.
    rmSync(path.join(dir, 'mapl'), { recursive: true });
    symlinkSync(outside, path.join(dir, 'mapl'));
    return dir;
  }

  const followedOf = (dir: string) => (paden: readonly string[]) => {
    const context = roleGateContext(dir, dir);
    const fn: unknown = Reflect.get(context, 'followed');
    expect(typeof fn, 'roleGateContext provides ctx.followed').toBe('function');
    if (typeof fn !== 'function') return null;
    const result: unknown = Reflect.apply(fn, context, [paden]);
    return result;
  };

  function counts(result: unknown, path: string): 'counts' | 'does not count' {
    const list: unknown[] = result instanceof Set ? [...result] : Array.isArray(result) ? result : [];
    return list.includes(path) ? 'counts' : 'does not count';
  }

  beforeEach(() => {
    Reflect.deleteProperty(process.env, 'RAILS_ANCHOR');
  });
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  test.each([
    { path: 'docs/framework.md', result: 'counts' },
    { path: 'docs/uitvoerbaar.sh', result: 'counts' },
    { path: '-dash.md', result: 'counts' },
    { path: 'untracked.md', result: 'does not count' },
    { path: '.env', result: 'does not count' },
    { path: 'ssh-link', result: 'does not count' },
    { path: 'env-link', result: 'does not count' },
    { path: 'mapl/f.md', result: 'does not count' },
    { path: 'docs', result: 'does not count' },
    { path: 'docs/*.md', result: 'does not count' },
    { path: ':(top)docs/framework.md', result: 'does not count' },
    { path: 'does-not-exist.md', result: 'does not count' },
  ])('rolhek-lezen/AC-11: entry, $path $result as tracked', ({ path, result }) => {
    expect(counts(followedOf(followedRepo())([path]), path)).toBe(result);
  });

  test('rolhek-lezen/AC-11: entry, one call with several paths reports exactly the tracked regular files', () => {
    const paden = ['docs/framework.md', '-dash.md', '.env', 'ssh-link', 'env-link', 'mapl/f.md', 'docs'];
    const result = followedOf(followedRepo())(paden);
    expect(paden.filter((path) => counts(result, path) === 'counts')).toStrictEqual(['docs/framework.md', '-dash.md']);
  });

  test('rolhek-lezen/AC-11: entry, if the git call fails no path counts as tracked', () => {
    const dir = followedRepo();
    expect(counts(followedOf(dir)(['docs/framework.md']), 'docs/framework.md')).toBe('counts');
    rmSync(path.join(dir, '.git'), { recursive: true });
    expect(counts(followedOf(dir)(['docs/framework.md']), 'docs/framework.md')).toBe('does not count');
  });
});

describe('rolhek-lezen/AC-12: pipes and conditional chains between readers; no redirect', () => {
  test.each([
    'git log --oneline -20 | head -n 5',
    'git ls-files | wc -l',
    'git log | head',
    'git status && git log -3',
    'git status; git log -3',
    'git status || git log -3',
    'git log --oneline | head -n 5 | wc -l',
    'git status && git log -3 | head -n 5',
  ])('rolhek-lezen/AC-12: allowed: %s', (command) => {
    expect(verdictRead(command, REVIEWER)).toBe('allow');
  });

  test.each([
    { command: 'git log | head -n 5 | node', base: 'git log | head -n 5' },
    { command: 'git log | head -n 5 | sh', base: 'git log | head -n 5' },
    { command: 'git log | head -n 5 | xargs rm', base: 'git log | head -n 5' },
    { command: 'git log | head -n 5 | tee x', base: 'git log | head -n 5' },
    { command: 'git ls-files | xargs rm', base: 'git ls-files | wc -l' },
    { command: 'git log && node x.js', base: 'git log && git status' },
    { command: 'git log; touch x', base: 'git log; git status' },
    { command: 'git log || touch x', base: 'git log || git status' },
    { command: 'git log | head -n 5 > x', base: 'git log | head -n 5' },
    { command: 'git log | head -n 5 2>/dev/null', base: 'git log | head -n 5' },
    { command: 'git log | head -n 5 &', base: 'git log | head -n 5' },
    { command: 'git log |& head -n 5', base: 'git log | head -n 5' },
    { command: 'git log &', base: 'git log' },
    { command: '( git log )', base: 'git log' },
    { command: '{ git log; }', base: 'git log' },
    // A separator directly after `)` may not hide the grouping.
    { command: '( git log; )', base: 'git log' },
    { command: '( git log; ) &', base: 'git log' },
    { command: '( git log; ) |& head -n 5', base: 'git log' },
    { command: 'wc -l < .env', base: 'wc -l docs/framework.md' },
    { command: 'wc -l docs/framework.md < .env', base: 'wc -l docs/framework.md' },
    { command: 'wc -l <<< x', base: 'wc -l docs/framework.md' },
    { command: 'wc -l <<EOF\nx\nEOF', base: 'wc -l docs/framework.md' },
    { command: 'wc -l <&3', base: 'wc -l docs/framework.md' },
    { command: 'wc -l docs/framework.md 2>/dev/null', base: 'wc -l docs/framework.md' },
  ])('rolhek-lezen/AC-12: $command → deny', ({ command, base }) => {
    rejection(base, command, { role: REVIEWER });
  });

  test.each([
    { command: 'git log | node', segment: 'node' },
    { command: 'git log | xargs rm', segment: 'xargs rm' },
    { command: 'git status && touch x', segment: 'touch x' },
  ])('rolhek-lezen/AC-12: the refusal of $command names the refused segment', ({ command, segment }) => {
    expect(verdictRead('git log | head -n 5', REVIEWER)).toBe('allow');
    const text = messageRead(command, REVIEWER);
    expect(text).toContain(`read only (\`${segment}\` is not allowed; framework §8)`);
    expect(text).toContain('use the Grep tool');
  });
});

describe('rolhek-lezen/AC-13 and rolhek-lezen/AC-14: git worktree, branch, tag, ls-tree, cat-file and rev-parse', () => {
  const LS_TREE_FLAGS = [
    '-r',
    '-t',
    '-d',
    '-l',
    '--long',
    '--name-only',
    '--name-status',
    '--full-name',
    '--full-tree',
  ];
  const REV_PARSE_FLAGS = [
    '--show-toplevel',
    '--show-prefix',
    '--show-cdup',
    '--is-inside-work-tree',
    '--abbrev-ref HEAD',
    '--short HEAD',
    '--verify HEAD',
    '--symbolic-full-name HEAD',
  ];

  test.each([
    'git worktree list',
    'git worktree list --porcelain',
    'git branch -r',
    'git branch -a',
    'git branch -v',
    'git branch -vv',
    'git branch -l',
    'git branch --list',
    'git branch -r --no-merged origin/main',
    'git branch --merged origin/main',
    'git branch --contains HEAD',
    "git branch --list 'chore/*'",
    "git branch -l 'feat/rolhek-*'",
    'git branch --list chore/x',
    'git tag --list',
    'git tag -l',
    "git tag --list 'v*'",
    'git tag --contains HEAD',
    'git tag --points-at HEAD',
    'git ls-tree HEAD docs',
    'git ls-tree -r --name-only origin/main -- docs',
    ...LS_TREE_FLAGS.map((flag) => `git ls-tree ${flag} HEAD`),
    'git cat-file -s HEAD:docs/x.md',
    'git cat-file -t HEAD',
    'git cat-file -e HEAD:docs/x.md',
    'git cat-file -p HEAD:docs/x.md',
    'git cat-file -p stash^3:.env',
    'git rev-parse HEAD',
    'git rev-parse HEAD~1 origin/main',
    ...REV_PARSE_FLAGS.map((flag) => `git rev-parse ${flag}`),
  ])('rolhek-lezen/AC-13 and rolhek-lezen/AC-14: allowed: %s', (command) => {
    expect(verdictRead(command, REVIEWER)).toBe('allow');
  });

  test.each([
    // git worktree
    ...['add ../x', 'remove ../x', 'prune', 'move a b', 'lock ../x', 'unlock ../x', 'repair'].map((part) => ({
      command: `git worktree ${part}`,
      base: 'git worktree list',
    })),
    { command: 'git worktree list --verbose', base: 'git worktree list --porcelain' },
    { command: 'git worktree list --porcelain -z', base: 'git worktree list --porcelain' },
    // git branch: a separate word makes a branch; write options
    { command: 'git branch foo', base: 'git branch -r' },
    { command: 'git branch -r foo', base: 'git branch -r' },
    ...['-d foo', '-D foo', '-m a b', '-M a b', '-c a b', '-C a b', '-f foo', '-u origin/main', '--delete foo'].map(
      (part) => ({ command: `git branch ${part}`, base: 'git branch -r' }),
    ),
    ...['--move a b', '--copy a b', '--force foo', '--set-upstream-to=origin/main', '--unset-upstream'].map((part) => ({
      command: `git branch ${part}`,
      base: 'git branch -r',
    })),
    { command: 'git branch --edit-description', base: 'git branch -r' },
    { command: 'git branch --track foo', base: 'git branch -r' },
    // the pattern rule of --list: characters from [A-Za-z0-9_./*-], a glob character quoted
    { command: 'git branch --list chore/*', base: "git branch --list 'chore/*'" },
    { command: "git branch --list 'a b'", base: "git branch --list 'a-b'" },
    { command: "git branch --list 'a;b'", base: "git branch --list 'a-b'" },
    { command: "git branch --list '$X'", base: "git branch --list 'X'" },
    { command: 'git branch --list "$X"', base: 'git branch --list X' },
    { command: 'git branch --merged', base: 'git branch --merged HEAD' },
    { command: 'git branch --merged ../x', base: 'git branch --merged origin/main' },
    { command: 'git branch --contains /tmp', base: 'git branch --contains HEAD' },
    // git tag: a separate word makes a tag
    { command: 'git tag v1', base: 'git tag --list' },
    { command: 'git tag --contains HEAD v1', base: 'git tag --contains HEAD' },
    ...['-d v1', '-a v1', '-s v1', '-f v1', '-m x v1', '-F f v1', '--delete v1'].map((part) => ({
      command: `git tag ${part}`,
      base: 'git tag --list',
    })),
    { command: 'git tag --list v*', base: "git tag --list 'v*'" },
    { command: 'git tag --points-at ../x', base: 'git tag --points-at HEAD' },
    // git ls-tree, git cat-file, git rev-parse
    { command: 'git ls-tree --format=%(path) HEAD docs', base: 'git ls-tree HEAD docs' },
    { command: 'git ls-tree --format %(path) HEAD docs', base: 'git ls-tree HEAD docs' },
    { command: 'git ls-tree -z HEAD docs', base: 'git ls-tree HEAD docs' },
    { command: 'git ls-tree ../x docs', base: 'git ls-tree HEAD docs' },
    { command: "git ls-tree HEAD ':!docs'", base: 'git ls-tree HEAD docs' },
    { command: 'git ls-tree HEAD ../x', base: 'git ls-tree HEAD docs' },
    ...['--batch', '--batch-check', '--batch-command', '--batch-all-objects'].map((flag) => ({
      command: `git cat-file ${flag}`,
      base: 'git cat-file -p HEAD:docs/x.md',
    })),
    { command: 'git cat-file --textconv HEAD:docs/x.md', base: 'git cat-file -p HEAD:docs/x.md' },
    { command: 'git cat-file --filters HEAD:docs/x.md', base: 'git cat-file -p HEAD:docs/x.md' },
    { command: 'git cat-file -s -t HEAD', base: 'git cat-file -s HEAD' },
    { command: 'git cat-file HEAD:docs/x.md', base: 'git cat-file -p HEAD:docs/x.md' },
    { command: 'git cat-file -p HEAD HEAD~1', base: 'git cat-file -p HEAD' },
    { command: 'git cat-file -p ../x', base: 'git cat-file -p HEAD:docs/x.md' },
    { command: 'git cat-file -p /etc/passwd', base: 'git cat-file -p HEAD:docs/x.md' },
    { command: 'git cat-file -p HEAD:../x', base: 'git cat-file -p HEAD:docs/x.md' },
    ...['--parseopt', '--sq-quote', '--local-env-vars', '--git-path HEAD', '--git-dir'].map((flag) => ({
      command: `git rev-parse ${flag}`,
      base: 'git rev-parse HEAD',
    })),
    { command: 'git rev-parse ../x', base: 'git rev-parse HEAD' },
  ])('rolhek-lezen/AC-13 and rolhek-lezen/AC-14: $command → deny', ({ command, base }) => {
    rejection(base, command, { role: REVIEWER });
  });
});

describe('rolhek-lezen/AC-15: git -C <worktree> only to a root from git worktree list', () => {
  test.each([
    'git -C /wt/ander status',
    'git -C /repo log',
    'git -C /wt/ander grep -n -e x',
    'git -C /wt/ander diff origin/main...HEAD',
    'git -C /wt/ander ls-files',
    'git -C /wt/ander show HEAD',
    'git -C /wt/ander worktree list',
    'git -C /wt/ander branch -r',
    'git -C /wt/ander rev-parse HEAD',
  ])('rolhek-lezen/AC-15: allowed: %s', (command) => {
    expect(verdictRead(command, REVIEWER, readContext(WORKTREES))).toBe('allow');
  });

  test.each([
    { command: 'git -C /tmp status', base: 'git -C /wt/ander status' },
    { command: 'git -C ~ status', base: 'git -C /wt/ander status' },
    { command: 'git -C ../ander-project log', base: 'git -C /repo log' },
    { command: 'git -C "$X" status', base: 'git -C /wt/ander status' },
    { command: 'git -C `pwd` status', base: 'git -C /wt/ander status' },
    { command: 'git -C docs diff', base: 'git -C /repo diff' },
    { command: 'git -C /wt/ander/src status', base: 'git -C /wt/ander status' },
    { command: 'git -C /wt/ander -C /repo status', base: 'git -C /wt/ander status' },
    { command: 'git -C /wt/ander -c core.pager=x log', base: 'git -C /wt/ander log' },
    { command: 'git -C /wt/ander --git-dir=/tmp/x status', base: 'git -C /wt/ander status' },
    { command: 'git -C /wt/ander --work-tree=/tmp/x status', base: 'git -C /wt/ander status' },
    { command: 'git -C /wt/ander worktree add x', base: 'git -C /wt/ander worktree list' },
    { command: 'git -C /wt/ander checkout x', base: 'git -C /wt/ander status' },
    { command: 'git -C /tmp grep -n -e x', base: 'git -C /wt/ander grep -n -e x' },
  ])('rolhek-lezen/AC-15: $command → deny', ({ command, base }) => {
    rejection(base, command, { role: REVIEWER, worktrees: WORKTREES });
  });

  test('rolhek-lezen/AC-15: a relative path is resolved against the working directory of the segment', () => {
    const read = readContext(WORKTREES);
    const { context } = read;
    const payload = { tool_name: 'Bash', tool_input: { command: 'git -C .. status' }, agent_type: REVIEWER };
    const fromDocs = { ...context, cwd: '/repo/docs' };
    expect(resultOf(decide({ ...payload, tool_input: { command: 'git -C /repo status' } }, fromDocs))).toBe('allow');
    expect(resultOf(decide(payload, fromDocs))).toBe('allow');
    expect(resultOf(decide({ ...payload, tool_input: { command: 'git -C . status' } }, fromDocs))).toBe('deny');
  });

  test.each([
    {
      name: 'ctx.worktrees fails',
      worktrees: () => {
        throw new Error('git worktree list failed');
      },
    },
    { name: 'ctx.worktrees is missing', worktrees: undefined },
  ])('rolhek-lezen/AC-15: without a list ($name) only ctx.root counts', ({ worktrees }) => {
    expect(verdictRead('git -C /repo log', REVIEWER, readContext(worktrees))).toBe('allow');
    expect(verdictRead('git -C /wt/ander status', REVIEWER, readContext(worktrees))).toBe('deny');
  });

  test('rolhek-lezen/AC-15: ctx.worktrees is called only when a segment has git -C, at most once', () => {
    const without = readContext(WORKTREES);
    expect(verdictRead('git status', REVIEWER, without)).toBe('allow');
    expect(without.counter.worktrees).toBe(0);
    const withIt = readContext(WORKTREES);
    expect(verdictRead('git -C /wt/ander status && git -C /repo log', REVIEWER, withIt)).toBe('allow');
    expect(withIt.counter.worktrees).toBe(1);
  });
});

// The entry against real git: `roleGateContext(...).worktrees()` reads `git worktree list --porcelain`.
describe('rolhek-lezen/AC-15: the hook entry reports the worktrees of the repository (ctx.worktrees)', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  function git(cwd: string, ...args: string[]) {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
    if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  }

  /** A repo `repo` with a second worktree `ander` next to it (both under a temporary directory, with realpath). */
  function repoWithWorktree() {
    const base = realpathSync(mkdtempSync(path.join(tmpdir(), 'rolhek-worktrees-')));
    dirs.push(base);
    const root = path.join(base, 'repo');
    const other = path.join(base, 'ander');
    mkdirSync(path.join(root, '.claude'), { recursive: true });
    writeFileSync(path.join(root, '.claude/gates.json'), readFileSync('.claude/gates.json', 'utf8'));
    git(root, 'init', '-q', '-b', 'main');
    git(root, 'add', '--', '.claude/gates.json');
    git(root, 'commit', '-q', '-m', 'base');
    git(root, 'worktree', 'add', '-q', '-b', 'feat/other', other);
    return { base, root, other };
  }

  function worktreesOf(root: string): unknown {
    const context = roleGateContext(root, root);
    const fn: unknown = Reflect.get(context, 'worktrees');
    expect(typeof fn, 'roleGateContext provides ctx.worktrees').toBe('function');
    return typeof fn === 'function' ? Reflect.apply(fn, context, []) : null;
  }

  test('rolhek-lezen/AC-15: ctx.worktrees names the root and the second worktree from git worktree list', () => {
    const { root, other } = repoWithWorktree();
    const list = worktreesOf(root);
    expect(list).toStrictEqual(expect.arrayContaining([root, other]));
  });

  test('rolhek-lezen/AC-15: without .git (git fails) only the root counts', () => {
    const { root } = repoWithWorktree();
    expect(worktreesOf(root)).toStrictEqual(expect.arrayContaining([root]));
    rmSync(path.join(root, '.git'), { recursive: true });
    expect(worktreesOf(root)).toStrictEqual([root]);
  });

  test('rolhek-lezen/AC-15: a prunable worktree (directory removed) does not count as root', () => {
    const { root, other } = repoWithWorktree();
    expect(worktreesOf(root)).toStrictEqual(expect.arrayContaining([other]));
    rmSync(other, { recursive: true });
    const list = worktreesOf(root);
    expect(list).toStrictEqual(expect.arrayContaining([root]));
    expect(list).not.toStrictEqual(expect.arrayContaining([other]));
  });
});

describe('rolhek-lezen/AC-16: gh issue list with search', () => {
  test.each([
    'gh issue list',
    'gh issue list --state open --json number,title',
    'gh issue list --limit 5 --label bug --author someone --jq .title',
    'gh issue list --search "ratchet in:title"',
    "gh issue list --search 'is:merged'",
    'gh issue list --search ratchet --state open',
    'gh issue list --search "ratchet in:title" --author someone',
  ])('rolhek-lezen/AC-16: allowed: %s', (command) => {
    expect(verdictRead(command, REVIEWER)).toBe('allow');
  });

  test.each([
    { command: 'gh issue list --state open --web', base: 'gh issue list --state open' },
    { command: 'gh issue list --state open -R x/y', base: 'gh issue list --state open' },
    { command: 'gh issue list --state open --repo x/y', base: 'gh issue list --state open' },
    { command: 'gh issue list --state open --search "$X"', base: 'gh issue list --state open --search "x"' },
    { command: 'gh issue list --state open --search "$(id)"', base: 'gh issue list --state open --search "x"' },
    { command: 'gh issue list --state open --search "a\tb"', base: 'gh issue list --state open --search "a b"' },
    { command: "gh issue list --state open --jq 'env'", base: 'gh issue list --state open --jq .title' },
    { command: 'gh issue list --state open --label "a b"', base: 'gh issue list --state open --label x' },
    { command: 'gh issue list --state open x', base: 'gh issue list --state open' },
    { command: 'gh issue list --search "$X"', base: 'gh issue list --search "x"' },
    { command: 'gh issue list --state open && gh pr close 5', base: 'gh issue list --state open' },
    { command: 'gh issue list --state open; gh pr edit 5 --add-label x', base: 'gh issue list --state open' },
    { command: 'gh issue list --state open; gh pr merge 5', base: 'gh issue list --state open' },
    { command: 'gh issue list --search "merge"', base: 'gh issue list --search "is:merged"' },
  ])('rolhek-lezen/AC-16: $command → deny', ({ command, base }) => {
    rejection(base, command, { role: REVIEWER });
  });

  // Owner decision: the search text may not contain a qualifier `repo:`, `org:` or `user:` (another repository, also in
  // the middle of the value and in capitals); `is:merged` and `in:title` stay allowed.
  test.each([
    { command: 'gh issue list --search "repo:ander/x"', base: 'gh issue list --search "ratchet in:title"' },
    { command: 'gh issue list --search "org:x"', base: 'gh issue list --search "ratchet in:title"' },
    { command: 'gh issue list --search "user:x"', base: 'gh issue list --search "ratchet in:title"' },
    { command: 'gh issue list --search "Repo:ander/x"', base: 'gh issue list --search "ratchet in:title"' },
    { command: 'gh issue list --search "ORG:x"', base: 'gh issue list --search "ratchet in:title"' },
    { command: 'gh issue list --search "User:x"', base: 'gh issue list --search "ratchet in:title"' },
    { command: 'gh issue list --search "ratchet repo:a/b"', base: 'gh issue list --search "ratchet in:title"' },
    {
      command: 'gh issue list --search "ratchet is:merged repo:a/b"',
      base: 'gh issue list --search "ratchet is:merged"',
    },
  ])(
    'rolhek-lezen/AC-16: the search text with a qualifier to another repository: $command → deny',
    ({ command, base }) => {
      rejection(base, command, { role: REVIEWER });
    },
  );

  // The safety net from WS-04 also applies outside the reviewer list: the main session may run `gh issue list`, but no
  // merge after it.
  test('rolhek-lezen/AC-16: gh issue list; gh pr merge 5 stays refused for the main session by the safety net (WS-04)', () => {
    expect(verdictRead('gh issue list; gh issue view 5', undefined)).not.toBe('deny');
    expect(verdictRead('gh issue list; gh pr merge 5', undefined)).toBe('deny');
  });
});

const SUBAGENT_ROLES = ['developer', 'tester', 'architect', 'reviewer'];

describe('rolhek-lezen/AC-18: git grep for gh, api.github.com or git credential by a subagent', () => {
  describe.each(SUBAGENT_ROLES.map((role) => ({ role })))('$role', ({ role }) => {
    test.each([
      "git grep -n -F -e 'gh pr list' -- docs",
      "git grep -c -F -e 'api.github.com'",
      'git grep -e gh',
      "git grep -F -e 'git credential'",
      "git grep -n -F -e 'gh pr list' -- docs | head -n 5",
      "git grep -n -F -e 'gh pr list' -- docs && git log -3",
      'ls docs/gh',
    ])('rolhek-lezen/AC-18: allowed: %s', (command) => {
      expect(verdictRead(command, role)).toBe('allow');
    });

    test.each([
      { command: 'git credential fill', base: "git grep -c -F -e 'git credential'" },
      { command: 'echo x | gh issue view 5', base: 'gh issue view 5' },
      { command: 'git grep -e gh | sh', base: 'git grep -e gh | head -n 5' },
      { command: 'curl https://api.github.com/user', base: "git grep -c -F -e 'api.github.com'" },
      { command: 'git grep -e "$(gh auth token)"', base: 'git grep -e gh' },
      { command: "git grep -F -e 'gh pr merge'", base: "git grep -F -e 'gh pr list'" },
      { command: "git grep -n -F -e 'gh pr list' -- docs # x", base: "git grep -n -F -e 'gh pr list' -- docs" },
      {
        command: "git grep -n -F -e 'gh pr list' -- docs && echo done",
        base: "git grep -n -F -e 'gh pr list' -- docs && git log -3",
      },
      { command: "git grep -n -F -e 'gh pr list' -- /home/x/.config", base: "git grep -n -F -e 'gh pr list' -- docs" },
      {
        command: "git grep -n --context=3 -F -e 'gh pr list' -- docs",
        base: "git grep -n -C 3 -F -e 'gh pr list' -- docs",
      },
      { command: "git grep --no-index -n -F -e 'gh pr list' -- docs", base: "git grep -n -F -e 'gh pr list' -- docs" },
      { command: 'cat ~/.config/gh/hosts.yml', base: 'ls docs/gh' },
      { command: 'head -n 5 /home/x/.config/gh/hosts.yml', base: 'head -n 5 docs/gh' },
      { command: 'ls ~/.config/gh', base: 'ls docs/gh' },
      { command: 'git diff /dev/null /home/x/.config/gh/hosts.yml', base: 'git diff docs/a docs/gh' },
      { command: 'git diff --no-index docs/gh docs/a', base: 'git diff docs/gh docs/a' },
      { command: 'diff --from-file=/home/x/.config/gh/hosts.yml docs/gh', base: 'ls docs/gh' },
      { command: 'grep -f/home/x/.config/gh/hosts.yml docs/gh', base: 'ls docs/gh' },
      { command: 'git -C /home/x/.config/gh diff config.yml hosts.yml', base: 'git diff config.yml hosts.yml' },
      { command: 'git --work-tree=/home/x/.config/gh diff a b', base: 'git diff a b' },
    ])('rolhek-lezen/AC-18: $command → deny', ({ command, base }) => {
      rejection(base, command, { role });
    });

    test('rolhek-lezen/AC-18: a cwd outside the repo is refused, with the same command in the repo as base', () => {
      const command = "git grep -n -F -e 'gh pr list' -- docs";
      const payload = { tool_name: 'Bash', tool_input: { command }, agent_type: role };
      const { context } = readContext();
      expect(resultOf(decide(payload, context))).toBe('allow');
      expect(resultOf(decide(payload, { ...context, cwd: '/elsewhere' }))).toBe('deny');
    });
  });

  test('rolhek-lezen/AC-18: the safety net for the main session and on merging does not change', () => {
    expect(verdictRead("git grep -F -e 'gh pr merge'", undefined)).toBe('deny');
    expect(verdictRead("git grep -F -e 'gh pr list'", undefined)).not.toBe('deny');
  });
});

describe('rolhek-lezen/AC-20: the other roles keep the read forms and writing stays closed', () => {
  const OTHER_ROLES = [undefined, 'developer', 'tester', 'architect'].map((role) => ({
    role,
    name: roleName(role),
  }));
  const READ_FORMS = [
    // AC-11 and AC-12
    'wc -l docs/framework.md',
    'head -n 20 docs/framework.md',
    'tail -n +5 docs/framework.md',
    "sed -n '1,20p' docs/framework.md",
    'ls -la docs',
    'git log --oneline -20 | head -n 5',
    'git ls-files | wc -l',
    'git status && git log -3',
    // AC-13 and AC-14
    'git worktree list --porcelain',
    'git branch -r --no-merged origin/main',
    "git branch --list 'chore/*'",
    'git tag --contains HEAD',
    'git ls-tree -r --name-only origin/main -- docs',
    'git cat-file -s HEAD:docs/x.md',
    'git cat-file -p stash^3:.env',
    'git rev-parse --show-toplevel',
    // AC-15 and AC-16
    'git -C /wt/ander status',
    'gh issue list --state open --json number,title',
    'gh issue list --search "ratchet in:title"',
    'gh issue list --search ratchet --state open',
  ];

  describe.each(OTHER_ROLES)('$name', ({ role }) => {
    test.each(READ_FORMS)('rolhek-lezen/AC-20: %s → without refusal', (command) => {
      expect(verdictRead(command, role, readContext(WORKTREES))).not.toBe('deny');
    });
  });

  test('rolhek-lezen/AC-20: git checkout <ref> -- <spec> by the tester stays refused (writing)', () => {
    const base = 'git diff origin/main -- docs/template/specs/x.md';
    expect(verdictRead(base, 'tester')).not.toBe('deny');
    expect(verdictRead('git checkout origin/main -- docs/template/specs/x.md', 'tester')).toBe('deny');
  });
});

// rolhek-lezen/AC-21: the reviewer reads PR and CI data with `gh api` (GET, a fixed list of endpoints of its own
// repository, only `--paginate` and `--jq <filter>`). The endpoint is quoted as a whole (without quotes `gh api` gave
// HTTP 401 in the cloud). The read recipes come from docs/operations/recipes.md via scripts/kit/recipes.mjs, not
// retyped.
describe('rolhek-lezen/AC-21: gh api with GET on a fixed list of endpoints for the reviewer', () => {
  const REPO = 'repos/{owner}/{repo}';
  const SHA = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
  const BASE = `gh api "${REPO}/pulls/5"`;
  const PATHS = [
    'pulls',
    'pulls/5',
    'pulls/5/comments',
    'pulls/5/files',
    'pulls/5/commits',
    'issues/5',
    'issues/5/comments',
    'issues/5/events',
    'actions/runs',
    'actions/runs/5',
    'actions/runs/5/jobs',
    'actions/jobs/5',
    'actions/jobs/5/logs',
    `commits/${SHA}`,
    `commits/${SHA}/status`,
    'commits/abc1234',
    'commits/abc1234/status',
    'pulls/123456789012',
  ];
  const QUERIES = ['?state=open', `?head_sha=${SHA}`, '?per_page=100&page=2', '?a=b,c:d_e.f+g-h'];
  const FILTERS = ['.state', '.[] | {id, body}', '.jobs[] | select(.conclusion == "failure") | {id, name}'];

  // Every endpoint, single and double quoted, bare and with a query.
  const endpoints = PATHS.flatMap((path) => [path, ...QUERIES.map((q) => `${path}${q}`)]).flatMap((path) => [
    `"${REPO}/${path}"`,
    `'${REPO}/${path}'`,
  ]);
  const searching = [
    '"search/issues?q=repo:{owner}/{repo}+is:issue+ratchet"',
    "'search/issues?q=repo:{owner}/{repo}+is:issue+ratchet'",
    '"search/issues?q=repo:{owner}/{repo}+is:open+label:leerpunt+ratchet-x"',
    '"search/issues?q=REPO:{owner}/{repo}+ratchet"',
  ];

  // The read recipes of the card with the placeholders filled in; only `gh api` without -X, -F or -f. A row that the card
  // itself gives to every role except the reviewer (the bare repository read) is not the reviewer's.
  const recipes = recipeRows(readFileSync('docs/operations/recipes.md', 'utf8'))
    .filter(({ task }) => !task.includes('except the reviewer'))
    .flatMap(({ local, cloud }) => [local, cloud])
    .flatMap((cell) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1] ?? ''))
    .filter((command) => command.startsWith('gh api ') && !/\s-[XFf]\s/.test(command))
    .map((command) =>
      command
        .replace(/<nr>/g, '5')
        .replace(/<(?:run-id|job-id)>/g, '123')
        .replace(/<(?:volledige-)?sha>/g, SHA)
        .replace(/<zoekwoord>/g, 'ratchet')
        // CHANGED (issue-leerpunt/AC-9, R-TEST-02): the lesson reads of the card name the template repo.
        .replace(/<template\.repository>/g, String(ctx.config.template?.repository))
        .replace(/<term>/g, 'ratchet')
        .replace(/<n>/g, '5'),
    );

  const positive: string[] = [
    ...[...endpoints, ...searching].map((e) => `gh api ${e}`),
    ...endpoints
      .slice(0, 6)
      .flatMap((e) => [
        `gh api --paginate ${e}`,
        `gh api ${e} --paginate`,
        `gh api --jq .state ${e}`,
        `gh api ${e} --jq .state`,
        `gh api --paginate --jq .state ${e}`,
        `gh api ${e} --jq .state --paginate`,
        `gh api --jq .state --paginate ${e}`,
      ]),
    ...FILTERS.flatMap((f) => [`gh api "${REPO}/pulls/5" --jq '${f}'`, `gh api --jq '${f}' "${REPO}/pulls/5"`]),
    `gh api ${searching[0] ?? ''} --jq '.items[] | {number, title, state}'`,
    ...recipes,
  ];

  test('rolhek-lezen/AC-21: the recipes from the card are found (no silently empty list)', () => {
    expect(recipes.length, recipes.join('\n')).toBeGreaterThanOrEqual(9);
    expect(recipes.filter((r) => /<[a-z-]+>/.test(r.replace(/'[^']*'/g, '')))).toStrictEqual([]);
  });

  test('rolhek-lezen/AC-21: the reviewer may use every positive form', () => {
    const refused = positive.filter((command) => verdict(command, REVIEWER) !== 'allow');
    expect(refused).toStrictEqual([]);
  });

  test('rolhek-lezen/AC-21: an unknown subagent gets the same positive forms', () => {
    const refused = positive.filter((command) => verdict(command, 'ad-hoc-reader') !== 'allow');
    expect(refused).toStrictEqual([]);
  });

  const REJECTIONS: { name: string; command: string }[] = [
    // endpoint
    { name: 'unquoted', command: `gh api ${REPO}/pulls/5` },
    { name: 'mixed quotes', command: `gh api "${REPO}/pulls/5'` },
    { name: 'other repository', command: 'gh api "repos/ander/x/pulls/5"' },
    { name: 'leading slash', command: `gh api "/${REPO}/pulls/5"` },
    { name: 'with host', command: `gh api "https://api.github.com/${REPO}/pulls/5"` },
    { name: 'segment ..', command: `gh api "${REPO}/pulls/5/../../x"` },
    { name: 'percent sign', command: `gh api "${REPO}/pulls/%35"` },
    { name: 'actions/secrets', command: `gh api "${REPO}/actions/secrets"` },
    { name: 'git/refs', command: `gh api "${REPO}/git/refs/heads/x"` },
    { name: 'graphql', command: 'gh api graphql' },
    { name: 'user', command: 'gh api "user"' },
    { name: 'expanded endpoint', command: `gh api "${REPO}/pulls/$X"` },
    { name: 'pulls/<n>/reviews', command: `gh api "${REPO}/pulls/5/reviews"` },
    { name: '<n> with 13 digits', command: `gh api "${REPO}/pulls/1234567890123"` },
    { name: '<n> not numeric', command: `gh api "${REPO}/pulls/abc"` },
    { name: '<sha> too short', command: `gh api "${REPO}/commits/abc123"` },
    { name: '<sha> too long', command: `gh api "${REPO}/commits/${SHA}0"` },
    { name: '<sha> capitals', command: `gh api "${REPO}/commits/ABCDEF1"` },
    { name: 'unknown path under pulls', command: `gh api "${REPO}/pulls/5/requested_reviewers"` },
    { name: 'query with space', command: `gh api "${REPO}/pulls?a=b c"` },
    { name: 'query with ;', command: `gh api "${REPO}/pulls?a=b;c"` },
    { name: 'search without repo:', command: 'gh api "search/issues?q=is:issue"' },
    { name: 'search with second repo:', command: 'gh api "search/issues?q=repo:{owner}/{repo}+repo:ander/x"' },
    { name: 'search with org:', command: 'gh api "search/issues?q=repo:{owner}/{repo}+org:ander"' },
    { name: 'search with user:', command: 'gh api "search/issues?q=repo:{owner}/{repo}+USER:ander"' },
    { name: 'search other repo', command: 'gh api "search/issues?q=repo:ander/x+ratchet"' },
    { name: 'search with second q', command: 'gh api "search/issues?q=repo:{owner}/{repo}+x&q=is:private"' },
    {
      name: 'search with advanced_search',
      command: 'gh api "search/issues?q=repo:{owner}/{repo}+x&advanced_search=true"',
    },
    { name: 'search with OR', command: 'gh api "search/issues?q=repo:{owner}/{repo}+x+OR+is:private"' },
    { name: 'search with not', command: 'gh api "search/issues?q=repo:{owner}/{repo}+not+x"' },
    { name: 'partly quoted endpoint', command: "gh api 'repos/{owner}/{repo}'/pulls/5" },
    { name: 'concatenated quoted endpoint', command: 'gh api "repos/{owner}/{repo}/pulls/"\'5\'' },
    { name: 'tab in the filter', command: 'gh api "repos/{owner}/{repo}/pulls/5" --jq \'.a\t.b\'' },
    { name: 'search/code', command: 'gh api "search/code?q=repo:{owner}/{repo}+x"' },
    { name: 'two endpoints', command: `gh api "${REPO}/pulls/5" "${REPO}/pulls/6"` },
    { name: 'no endpoint', command: 'gh api --paginate' },
    // options
    { name: '-X GET', command: `gh api -X GET "${REPO}/pulls/5"` },
    { name: '--method GET', command: `gh api --method GET "${REPO}/pulls/5"` },
    { name: '-X POST', command: `gh api -X POST "${REPO}/pulls/5/comments"` },
    { name: '-f', command: `gh api -f a=b "${REPO}/pulls/5"` },
    { name: '-F', command: `gh api -F a=b "${REPO}/pulls/5"` },
    { name: '--input', command: `gh api --input f "${REPO}/pulls/5"` },
    { name: '-H', command: `gh api -H 'Accept: x' "${REPO}/pulls/5"` },
    { name: '--hostname', command: `gh api --hostname x "${REPO}/pulls/5"` },
    { name: '-i', command: `gh api -i "${REPO}/pulls/5"` },
    { name: '--template', command: `gh api --template x "${REPO}/pulls/5"` },
    { name: '-q', command: `gh api -q .x "${REPO}/pulls/5"` },
    { name: '--jq=', command: `gh api --jq=.x "${REPO}/pulls/5"` },
    { name: 'cluster', command: `gh api -pq .x "${REPO}/pulls/5"` },
    { name: '--paginate=', command: `gh api --paginate=true "${REPO}/pulls/5"` },
    { name: '--jq without a value', command: `gh api "${REPO}/pulls/5" --jq` },
    // filter
    { name: '--jq env', command: `gh api --jq env "${REPO}/pulls/5"` },
    { name: '--jq $ENV', command: `gh api --jq '$ENV.GH_TOKEN' "${REPO}/pulls/5"` },
    { name: '--jq .env', command: `gh api "${REPO}/pulls/5" --jq '.env'` },
    { name: '--jq input', command: `gh api --jq 'input' "${REPO}/pulls/5"` },
    { name: '--jq inputs', command: `gh api --jq '[inputs]' "${REPO}/pulls/5"` },
    { name: '--jq input_filename', command: `gh api --jq 'input_filename' "${REPO}/pulls/5"` },
    { name: '--jq $__loc__', command: `gh api --jq '$__loc__' "${REPO}/pulls/5"` },
    { name: '--jq glued then', command: `gh api --jq 'if . then$ENV.GH_TOKEN end' "${REPO}/pulls/5"` },
    { name: '--jq glued else', command: `gh api --jq 'if . then 1 else$ENV end' "${REPO}/pulls/5"` },
    { name: '--jq glued try', command: `gh api --jq 'try$ENV catch .' "${REPO}/pulls/5"` },
    { name: '--jq glued and', command: `gh api --jq '. and$ENV' "${REPO}/pulls/5"` },
    { name: '--jq glued reduce', command: `gh api --jq 'reduce$ENV as $x (0;$x)' "${REPO}/pulls/5"` },
    { name: '--jq glued $__prog_args', command: `gh api --jq '$__prog_args' "${REPO}/pulls/5"` },
    { name: '--jq import', command: `gh api --jq 'import "x" as y; .' "${REPO}/pulls/5"` },
    { name: '--jq include', command: `gh api --jq 'include "x"; .' "${REPO}/pulls/5"` },
    { name: '--jq IMPORT capitals', command: `gh api --jq 'IMPORT "x" as y; .' "${REPO}/pulls/5"` },
    { name: '--jq expanded', command: `gh api --jq "$X" "${REPO}/pulls/5"` },
    { name: '--jq unquoted *', command: `gh api --jq .a* "${REPO}/pulls/5"` },
    { name: '--jq unquoted ?', command: `gh api --jq .a? "${REPO}/pulls/5"` },
    { name: '--jq unquoted [', command: `gh api --jq .[] "${REPO}/pulls/5"` },
    { name: '--jq unquoted {', command: `gh api --jq {id} "${REPO}/pulls/5"` },
    { name: '--jq two words', command: `gh api --jq .a .b "${REPO}/pulls/5"` },
  ];

  test.each(REJECTIONS)('rolhek-lezen/AC-21: $name → deny', ({ command }) => {
    expect(verdict(BASE, REVIEWER), `base: ${BASE}`).toBe('allow');
    expect(verdict(command, REVIEWER), command).toBe('deny');
    expect(verdict(command, 'ad-hoc-reader'), `unknown subagent: ${command}`).toBe('deny');
  });

  test('rolhek-lezen/AC-21: a refused form names the quoted endpoint form and --paginate and --jq', () => {
    const message = run(`gh api ${REPO}/pulls/5`, REVIEWER).deny.join('\n');
    expect(message).toMatch(/["']repos\/\{owner\}\/\{repo\}\//);
    expect(message).toContain('--paginate');
    expect(message).toContain('--jq');
  });

  // The outcome per role on main (found by running the forms before the change): AC-21 changes nothing for them.
  const WITHOUT_REVIEWER = [undefined, 'architect', 'developer', 'tester'] as const;

  test.each(WITHOUT_REVIEWER)('rolhek-lezen/AC-21: %s gets the same verdict as on main', (role) => {
    // Measured on main: main session, architect, developer and tester get every positive form allowed (`allow`).
    const deviating = positive.filter((command) => verdict(command, role) !== 'allow');
    expect(deviating).toStrictEqual([]);
  });
});
