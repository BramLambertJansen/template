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
import { rolhekContext } from '../../rails/hooks/lib/rolhek-context.mjs';
import { decide as gate, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { onlyReplacedIssue, withoutReplacedIssue } from '../support/replaced-issue.ts';
import { receptRijen } from '../../scripts/kit/recepten.mjs';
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
    // rolhek-github-route-replaced.test.ts). Cases below that test option parsing use `gh issue` or `gh api`.
    // pnpm leespad: flag --json, with value --ref
    'pnpm leespad',
    'pnpm leespad --json',
    'pnpm leespad --ref origin/main',
    'pnpm leespad --json --ref origin/main',
    // pnpm meting: flags --json --pr-tabel --trend --help, with value --branch --sessie (--schaduw is gone: spec schaduwmodus-weg)
    'pnpm meting',
    'pnpm meting --json',
    'pnpm meting --pr-tabel',
    'pnpm meting --trend',
    'pnpm meting --help',
    'pnpm meting --branch feat/x',
    'pnpm meting --sessie abc-123',
    'pnpm meting --json --branch claude/rolhek-lezen --sessie s_01:x',
  ])('allowed: %s', (command) => {
    expect(verdict(command, REVIEWER)).toBe('allow');
  });

  // CHANGED (spec schaduwmodus-weg, owner approval 2026-12-20): schaduwmodus/AC-20 allowed --schaduw; shadow mode is gone,
  // so the read form no longer holds the flag.
  test('schaduwmodus-weg/AC-6: the reviewer may no longer run pnpm meting --schaduw; pnpm meting --json stays allowed', () => {
    for (const command of [
      'pnpm meting --schaduw',
      'pnpm meting --schaduw --json',
      'pnpm meting --schaduw --branch feat/x',
    ])
      expect(verdict(command, REVIEWER), command).toBe('deny');
    expect(verdict('pnpm meting --json', REVIEWER)).toBe('allow');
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
    { name: 'issue view --web', command: 'gh issue view 5 --web', basis: 'gh issue view 5' },
    { name: 'issue view -w', command: 'gh issue view 5 -w', basis: 'gh issue view 5' },
    {
      name: '--comments has no value',
      command: 'gh issue view 5 --comments --web',
      basis: 'gh issue view 5 --comments',
    },
    { name: 'a flag has no value', command: 'gh issue view 1 --comments -x', basis: 'gh issue view 1 --comments' },
    { name: 'view --web', command: 'gh issue view 1 --web', basis: 'gh issue view 1' },
    { name: 'issue list --web', command: 'gh issue list --web', basis: 'gh issue list' },
    {
      name: 'list --web after a value',
      command: 'gh issue list --state open --web',
      basis: 'gh issue list --state open',
    },
    { name: 'issue view -R', command: 'gh issue view 5 -R o/r', basis: 'gh issue view 5' },
    { name: 'issue view --repo', command: 'gh issue view 5 --repo o/r', basis: 'gh issue view 5' },
    { name: 'issue list --repo=', command: 'gh issue list --repo=o/r', basis: 'gh issue list' },
    { name: 'view -R before the action', command: 'gh -R o/r issue view 1', basis: 'gh issue view 1' },
    { name: 'list --repo', command: 'gh issue list --repo o/r', basis: 'gh issue list' },
    { name: 'gh api (read)', command: 'gh api repos/o/r/issues/5', basis: 'gh issue view 5' },
    {
      name: 'gh api (runs)',
      command: 'gh api repos/o/r/actions/runs/1',
      basis: 'gh api "repos/{owner}/{repo}/actions/runs/1"',
    },
    // other actions of the same groups
    { name: 'issue create', command: 'gh issue create --title x', basis: 'gh issue list' },
    { name: 'issue comment', command: 'gh issue comment 5', basis: 'gh issue view 5' },
    { name: 'issue close', command: 'gh issue close 5', basis: 'gh issue view 5' },
    { name: 'run rerun', command: 'gh run rerun 1', basis: 'gh issue view 1' },
    { name: 'run download', command: 'gh run download 1', basis: 'gh issue view 1' },
    { name: 'run cancel', command: 'gh run cancel 1', basis: 'gh issue view 1' },
    // --jq only with paths: no jq functions such as env (tokens from the environment)
    { name: '--jq env', command: 'gh issue view 5 --jq env', basis: 'gh issue view 5 --jq .title' },
    { name: '--jq .x,env', command: 'gh issue view 1 --jq .x,env', basis: 'gh issue view 1 --jq .x,.y' },
    { name: '--jq without a dot', command: 'gh issue list --jq length', basis: 'gh issue list --jq .title' },
    // attached values and clusters are not in the list
    { name: '--json=…', command: 'gh issue view 5 --json=title', basis: 'gh issue view 5 --json title' },
    { name: '--limit=…', command: 'gh issue list --limit=5', basis: 'gh issue list --limit 5' },
    { name: 'short -L5', command: 'gh issue list -L5', basis: 'gh issue list --limit 5' },
    { name: 'short -l', command: 'gh issue list -l bug', basis: 'gh issue list --label bug' },
    { name: 'short -s', command: 'gh issue list -s open', basis: 'gh issue list --state open' },
    { name: 'short -q', command: 'gh issue view 1 -q .x', basis: 'gh issue view 1 --jq .x' },
    { name: 'view -v', command: 'gh issue view 1 -v', basis: 'gh issue view 1' },
    { name: 'view --exit-status', command: 'gh issue view 1 --exit-status', basis: 'gh issue view 1' },
    { name: 'view --attempt', command: 'gh issue view 1 --attempt 2', basis: 'gh issue view 1' },
    // `--search` is in the list since AC-16; an expanded value stays closed.
    {
      name: 'issue list --search with an expanded value',
      command: 'gh issue list --search "$X"',
      basis: 'gh issue list --search x',
    },
    { name: 'leespad --ref=…', command: 'pnpm leespad --ref=main', basis: 'pnpm leespad --ref main' },
    { name: 'leespad unknown flag', command: 'pnpm leespad --write', basis: 'pnpm leespad' },
    { name: 'meting --branch=…', command: 'pnpm meting --branch=x', basis: 'pnpm meting --branch x' },
    { name: 'meting unknown flag', command: 'pnpm meting --write', basis: 'pnpm meting' },
    { name: 'meting cluster', command: 'pnpm meting -jh', basis: 'pnpm meting --json' },
    { name: 'pnpm option before the script', command: 'pnpm -s meting --json', basis: 'pnpm meting --json' },
    { name: 'pnpm run meting', command: 'pnpm run meting --json', basis: 'pnpm meting --json' },
    // git ls-files is flagless
    { name: 'ls-files -o', command: 'git ls-files -o', basis: 'git ls-files' },
    { name: 'ls-files --others', command: 'git ls-files --others', basis: 'git ls-files' },
    { name: 'ls-files -z', command: 'git ls-files -z', basis: 'git ls-files' },
    { name: 'ls-files --format=…', command: 'git ls-files --format=x', basis: 'git ls-files' },
    { name: 'ls-files -C3', command: 'git ls-files -C3', basis: 'git ls-files' },
    { name: 'ls-files -efoo', command: 'git ls-files -efoo', basis: 'git ls-files' },
    { name: 'ls-files -nOvim', command: 'git ls-files -nOvim', basis: 'git ls-files' },
    { name: 'git option before ls-files', command: 'git -C /tmp ls-files', basis: 'git ls-files' },
    // values with characters with which the shell of pnpm can run something
    { name: 'value with $', command: "pnpm meting --branch '$(touch x)'", basis: 'pnpm meting --branch x' },
    { name: 'value with backtick', command: "pnpm meting --sessie '`id`'", basis: 'pnpm meting --sessie x' },
    { name: 'value with ;', command: "pnpm meting --branch 'a;touch x'", basis: 'pnpm meting --branch x' },
    { name: 'value with space', command: "pnpm leespad --ref 'a b'", basis: 'pnpm leespad --ref x' },
    {
      name: 'value with single quote',
      command: `pnpm meting --sessie "a'b"`,
      basis: 'pnpm meting --sessie x',
    },
    { name: 'value with double quote', command: `pnpm leespad --ref 'a"b'`, basis: 'pnpm leespad --ref x' },
    { name: 'gh value with space', command: "gh issue list --label 'a b'", basis: 'gh issue list --label x' },
    { name: 'gh value with $', command: "gh issue view 1 --jq '$x'", basis: 'gh issue view 1 --jq .x' },
    // a second command or a redirection
    // CHANGED (issue-leerpunt/AC-1, R-TEST-02): `gh issue view` is replaced; a `gh api` read carries the case.
    {
      name: 'second command',
      command: 'gh api "repos/{owner}/{repo}/pulls/5"; touch a',
      basis: 'gh api "repos/{owner}/{repo}/pulls/5"',
    },
    {
      name: 'redirection',
      command: 'gh api "repos/{owner}/{repo}/pulls/1" > log.txt',
      basis: 'gh api "repos/{owner}/{repo}/pulls/1"',
    },
    {
      name: 'pipe to a non-reader',
      command: 'gh api "repos/{owner}/{repo}/pulls/1" | node',
      basis: 'gh api "repos/{owner}/{repo}/pulls/1"',
    },
  ])('$name → deny', ({ command, basis }) => {
    expect(verdict(basis, REVIEWER)).toBe('allow');
    expect(verdict(command, REVIEWER)).toBe('deny');
  });

  // Edge cases: the refusal of git blame, wc and pipes points to a route that works (AC-10, at the bottom).

  test('git show <ref>:<path> stays allowed', () => {
    expect(verdict('git show HEAD:src/api/server.ts', REVIEWER)).toBe('allow');
  });

  test.each([
    { command: '/usr/bin/env gh issue view 5', basis: 'gh issue view 5' },
    { command: './env git ls-files', basis: 'git ls-files' },
    { command: 'gh issue view $N', basis: 'gh issue view 5' },
    { command: 'pnpm meting --branch $B', basis: 'pnpm meting --branch x' },
  ])('path wrapper or expanded argument: $command → deny', ({ command, basis }) => {
    expect(verdict(basis, REVIEWER)).toBe('allow');
    expect(verdict(command, REVIEWER)).toBe('deny');
  });
});

const ALLE_ROLLEN: readonly (string | undefined)[] = [undefined, 'developer', 'tester', 'architect', 'reviewer'];
const rolNaam = (role: string | undefined) => role ?? 'main session';

describe('rolhek-lezen/AC-2: git diff|log|show --output and git grep -O for every role', () => {
  const OUTPUT = [
    { command: 'git diff --output out.txt', basis: 'git diff' },
    { command: 'git diff --output=out.txt', basis: 'git diff' },
    { command: 'git diff --outp=out.txt', basis: 'git diff' },
    { command: 'git diff --outpu out.txt', basis: 'git diff' },
    { command: 'git diff HEAD --output=/tmp/x.patch', basis: 'git diff HEAD' },
    { command: 'git log --output out.txt', basis: 'git log' },
    { command: 'git log -p --output=out.txt', basis: 'git log -p' },
    { command: 'git log --outp=out.txt', basis: 'git log' },
    { command: 'git show --output out.txt', basis: 'git show' },
    { command: 'git show HEAD --output=out.txt', basis: 'git show HEAD' },
    { command: 'git show --outp=out.txt', basis: 'git show' },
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
  const FAMILIE = [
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
  const GEEN_SCHRIJFOPTIE = [
    'git log --oneline',
    'git diff --output-indicator-new=x',
    // no write option; refused for the reviewer as an attached value (AC-6, own negative case below)
    'git grep -eFOO',
  ];
  // AC-6: `-e <patroon>` is allowed for every role, also for the reviewer; `-e -O` searches the text `-O`.
  const GREP_PATROON = ['git grep -e FOO', 'git grep -e -O'];

  describe.each(ALLE_ROLLEN.map((role) => ({ role, naam: rolNaam(role) })))('$naam', ({ role }) => {
    test.each(FAMILIE)('%s → deny', (command) => {
      expect(verdict(command, role)).toBe('deny');
    });
    if (role !== REVIEWER)
      test.each(GEEN_SCHRIJFOPTIE)('%s → not refused', (command) => {
        expect(verdict(command, role)).not.toBe('deny');
      });
    test.each(GREP_PATROON)('%s → not refused', (command) => {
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
    test.each(OUTPUT)('$command → deny', ({ command, basis }) => {
      expect(verdict(basis, role)).not.toBe('deny');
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
    { command: 'gh issue view 5 --web', opties: ['--comments', '--json', '--jq'] },
    { command: 'gh issue list --web', opties: ['--label', '--state', '--limit', '--json', '--jq'] },
    { command: 'pnpm leespad --write', opties: ['--json', '--ref'] },
    {
      command: 'pnpm meting --write',
      opties: ['--json', '--pr-tabel', '--trend', '--help', '--branch', '--sessie'], // CHANGED: no --schaduw (spec schaduwmodus-weg)
    },
  ])('$command: the refusal names the allowed options', ({ command, opties }) => {
    const melding = run(command, REVIEWER).deny.join('\n');
    for (const optie of opties) expect(melding).toContain(optie);
  });

  test.each([
    'git diff',
    'git diff --stat',
    'git diff origin/main...HEAD -- src',
    'git log --oneline -5',
    'git show HEAD',
    'git status --short',
    'node scripts/kit/feiten.mjs gates specs fase',
    // leesbudget/AC-9: reviewer.md prescribes `feiten.mjs hoofdstuk`, ADR 0064 point 2.
    'node scripts/kit/feiten.mjs hoofdstuk 9',
  ])('stays allowed for the reviewer: %s', (command) => {
    expect(verdict(command, REVIEWER)).toBe('allow');
  });
});

describe('rolhek-lezen/AC-4: no variable before a command of the reviewer', () => {
  const BASIS = [
    'git ls-files',
    'git diff',
    'git log',
    'git show HEAD',
    'git status',
    'gh issue view 5',
    'gh issue list',
    'gh api "repos/{owner}/{repo}/pulls/1"',
    'pnpm leespad',
    'pnpm meting --json',
    'node scripts/kit/feiten.mjs fase',
  ];
  const VARIABELEN = ['METING_GH=/tmp/x', 'GIT_EXTERNAL_DIFF=/tmp/x', 'NODE_OPTIONS=--require=/tmp/x.js'];
  const GEVALLEN = BASIS.flatMap((basis) =>
    VARIABELEN.flatMap((variabele) => [
      { basis, command: `${variabele} ${basis}` },
      { basis, command: `env ${variabele} ${basis}` },
    ]),
  );

  test.each(GEVALLEN)('$command → deny', ({ basis, command }) => {
    expect(verdict(basis, REVIEWER)).toBe('allow');
    expect(verdict(command, REVIEWER)).toBe('deny');
  });

  test('LC_ALL=C git status → deny (base git status passes)', () => {
    expect(verdict('git status', REVIEWER)).toBe('allow');
    expect(verdict('LC_ALL=C git status', REVIEWER)).toBe('deny');
  });
});

describe('rolhek-lezen/AC-5: main session, developer and tester unchanged outside AC-2', () => {
  const LEZEN = ['git ls-files', 'git ls-files -o', 'git ls-files -- src'];
  describe.each([undefined, 'developer', 'tester'].map((role) => ({ role, naam: rolNaam(role) })))(
    '$naam',
    ({ role }) => {
      test.each(LEZEN)('%s → allow as now', (command) => {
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
const melding = (command: string) => run(command, REVIEWER).deny.join('\n');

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
    const tekst = melding('git grep -n -e x -P');
    for (const optie of ['-n', '-i', '-C <n>', '-e']) expect(tekst).toContain(optie);
    expect(tekst).toContain('control character');
  });

  // AC-7: an unquoted glob or brace character in a pattern or separate word is refused; the base with quotes passes.
  test.each(['git grep x*', 'git grep -e a?', 'git grep {a,b}', 'git grep -n -e x[ab]'])('%s → deny', (command) => {
    expect(verdict("git grep 'x*'", REVIEWER)).toBe('allow');
    expect(verdict(command, REVIEWER)).toBe('deny');
    expect(melding(command)).toContain('only between single quotes');
  });

  // For the other roles git grep does not change.
  test.each([undefined, 'developer', 'tester'])('%s: git grep stays as now', (role) => {
    expect(verdict('git grep -n -e x', role)).not.toBe('deny');
    expect(verdict('git grep --no-index -e x', role)).not.toBe('deny');
  });

  // The safety net on a gh merge command as a pattern still applies, with a workaround base that passes. From AC-18
  // on, `git grep -e gh`, `-F -e 'api.github.com'` and `-F -e 'git credential'` go through (see the AC-18 block at the
  // bottom).
  test.each([{ command: "git grep -F -e 'gh pr merge'", basis: "git grep -F -e 'merge'" }])(
    'safety net: $command → deny',
    ({ command, basis }) => {
      expect(verdict(basis, REVIEWER)).toBe('allow');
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
    { name: 'unquoted *.md', command: 'git ls-files -- *.md', basis: 'git ls-files -- docs' },
    { name: ':!docs', command: "git ls-files -- ':!docs'", basis: 'git ls-files -- docs' },
    { name: ':(attr:x)', command: "git ls-files -- ':(attr:x)'", basis: 'git ls-files -- docs' },
    { name: '/*', command: "git ls-files -- '/*'", basis: 'git ls-files -- docs' },
    { name: '~/*', command: "git ls-files -- '~/*'", basis: 'git ls-files -- docs' },
    { name: '../*', command: "git ls-files -- '../*'", basis: 'git ls-files -- docs' },
    { name: 'docs/../../*', command: "git ls-files -- 'docs/../../*'", basis: 'git ls-files -- docs' },
    { name: ':!docs without --', command: "git ls-files ':!docs'", basis: 'git ls-files docs' },
    { name: '/* without --', command: "git ls-files '/*'", basis: 'git ls-files docs' },
    { name: '../* without --', command: "git ls-files '../*'", basis: 'git ls-files docs' },
    { name: 'ls-files stays flagless', command: "git ls-files -z '*.md'", basis: "git ls-files '*.md'" },
    { name: 'grep: :! after --', command: "git grep -n -e x -- ':!docs'", basis: "git grep -n -e x -- 'src/*.ts'" },
    { name: 'grep: ../* after --', command: "git grep -n -e x -- '../*'", basis: "git grep -n -e x -- 'src/*.ts'" },
    { name: 'grep: / after --', command: "git grep -n -e x -- '/etc/*'", basis: "git grep -n -e x -- 'src/*.ts'" },
  ])('$name → deny', ({ command, basis }) => {
    expect(verdict(basis, REVIEWER)).toBe('allow');
    expect(verdict(command, REVIEWER)).toBe('deny');
  });

  test("unquoted glob: the message names git ls-files -- '*.md'", () => {
    expect(verdict('git ls-files -- docs', REVIEWER)).toBe('allow');
    expect(melding('git ls-files -- *.md')).toContain("git ls-files -- '*.md'");
  });

  test('quoted glob in a command the role gate does not read with certainty: false positive with its own message', () => {
    expect(verdict("git grep -n -e '##' -- docs", REVIEWER)).toBe('allow');
    const tekst = melding("git grep -n -e '## ' -- '*.md'");
    expect(tekst).toContain('leave the glob out or search in a directory (for example `-- docs`)');
    expect(tekst).not.toContain("-- '*.md'");
  });

  test("truly unquoted glob in such a command: the message names '*.md'", () => {
    const tekst = melding("git grep -n -e '## ' -- *.md");
    expect(tekst).toContain("'*.md'");
    expect(tekst).not.toContain('leave the glob out');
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
  const GEWEIGERD = ['git blame x', 'cat x'];
  const COMMANDO = /^reviewer: read only \(`([^`]*)` is not allowed; framework §8\)/;

  // The template is the real refusal text with only the refused command replaced by `<commando>`.
  const sjabloon = (command: string) => {
    const tekst = run(command, REVIEWER).deny[0] ?? '';
    const gevonden = COMMANDO.exec(tekst)?.[1];
    return gevonden === undefined ? tekst : tekst.replace(`\`${gevonden}\``, '`<commando>`');
  };
  const termen = (tekst: string) =>
    [...tekst.matchAll(/`([^`]+)`/g)]
      .map((m) => m[1] ?? '')
      .filter((term) => term.includes('<tekst>') || term.includes('<glob>'));

  test('the refusal text of git blame and cat is one template with placeholders', () => {
    const eerste = sjabloon('git blame x');
    for (const command of GEWEIGERD) expect(sjabloon(command)).toBe(eerste);
    for (const plaatshouder of ['<commando>', '<tekst>', '<glob>']) expect(eerste).toContain(plaatshouder);
    expect(eerste).toContain('use the Grep tool');
  });

  test('every term with <tekst> or <glob>, filled in with 7 dagen and *.md, gives allow for the reviewer', () => {
    const lijst = termen(sjabloon('git blame x'));
    expect(lijst.length).toBeGreaterThanOrEqual(3);
    for (const term of lijst) {
      expect(term).not.toContain('<commando>');
      const commando = term.replaceAll('<tekst>', '7 dagen').replaceAll('<glob>', '*.md');
      expect(verdict(commando, REVIEWER), commando).toBe('allow');
    }
  });
});

// docs/template/specs/rolhek-lezen.md AC-11 to AC-20 (ADR 0099): the read list of the reviewer (and so of every unknown
// subagent) gets wider, writing stays closed. `ctx.gevolgd(paden)` (AC-11) and `ctx.werkmappen()` (AC-15) come from the
// hook entry; here they are stubs that count their calls. Assumption about the shape (the spec does not name it):
// `gevolgd` gives a Set with the passed paths that count as a tracked regular file; `werkmappen` gives the roots as a
// list.
const GEVOLGD = ['docs/framework.md', 'docs/a.md', 'docs/b.md', 'docs/gh', 'scripts/kit/pr-merge.mjs'];
const WERKMAPPEN = (): string[] => ['/repo', '/wt/ander'];
const relatief = (pad: string) => (pad.startsWith('/repo/') ? pad.slice('/repo/'.length) : pad);

function leesContext(werkmappen?: () => string[]) {
  const gevolgdAanroepen: string[][] = [];
  const teller = { werkmappen: 0 };
  const context = {
    ...ctx,
    gevolgd: (paden: readonly string[]) => {
      gevolgdAanroepen.push([...paden]);
      return new Set(paden.filter((pad) => GEVOLGD.includes(relatief(pad))));
    },
    ...(werkmappen === undefined
      ? {}
      : {
          werkmappen: () => {
            teller.werkmappen += 1;
            return werkmappen();
          },
        }),
  };
  return { context, gevolgdAanroepen, teller };
}
type LeesContext = ReturnType<typeof leesContext>;

function uitslagVan(decision: ReturnType<typeof decide>): Verdict {
  if (decision.deny.length > 0) return 'deny';
  if (decision.ask.length > 0) return 'ask';
  return decision.context.length > 0 ? 'context' : 'allow';
}

// A throwing `decide` is an outcome of its own, so that a missing provision fails as an assertion.
function verdictLees(command: string, role: string | undefined, lees: LeesContext = leesContext()): Verdict | 'error' {
  const payload = { tool_name: 'Bash', tool_input: { command }, ...(role === undefined ? {} : { agent_type: role }) };
  try {
    return uitslagVan(decide(payload, lees.context));
  } catch {
    return 'error';
  }
}

function meldingLees(command: string, role: string, lees: LeesContext = leesContext()): string {
  return decide({ tool_name: 'Bash', tool_input: { command }, agent_type: role }, lees.context).deny.join('\n');
}

interface Afwijzing {
  role: string | undefined;
  werkmappen?: (() => string[]) | undefined;
}

// Every negative case has a base that passes first and differs from it by one word, option or character.
function afwijzing(basis: string, command: string, { role, werkmappen }: Afwijzing) {
  expect(verdictLees(basis, role, leesContext(werkmappen)), `base: ${basis}`).toBe('allow');
  expect(verdictLees(command, role, leesContext(werkmappen)), command).toBe('deny');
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
    expect(verdictLees(command, REVIEWER)).toBe('allow');
  });

  test.each([
    // sed: only `sed -n '<a>p'` or `sed -n '<a>,<b>p'`
    { command: "sed -i '1p' docs/framework.md", basis: "sed -n '1p' docs/framework.md" },
    { command: "sed --in-place '1p' docs/framework.md", basis: "sed -n '1p' docs/framework.md" },
    { command: "sed -ni '1p' docs/framework.md", basis: "sed -n '1p' docs/framework.md" },
    { command: "sed -n '1w x' docs/framework.md", basis: "sed -n '1p' docs/framework.md" },
    { command: "sed -n '1e touch x' docs/framework.md", basis: "sed -n '1p' docs/framework.md" },
    { command: "sed -n 's/a/b/p' docs/framework.md", basis: "sed -n '1p' docs/framework.md" },
    { command: "sed -e '1p' docs/framework.md", basis: "sed -n '1p' docs/framework.md" },
    { command: 'sed -f s.sed docs/framework.md', basis: "sed -n '1p' docs/framework.md" },
    { command: "sed -E '1p' docs/framework.md", basis: "sed -n '1p' docs/framework.md" },
    { command: "sed '1p' docs/framework.md", basis: "sed -n '1p' docs/framework.md" },
    { command: "sed -n '/x/p' docs/framework.md", basis: "sed -n '1p' docs/framework.md" },
    { command: "sed -n '1p;2p' docs/framework.md", basis: "sed -n '1p' docs/framework.md" },
    { command: "sed -n '12345678p' docs/framework.md", basis: "sed -n '1234567p' docs/framework.md" },
    { command: "sed -n '1p' docs/framework.md -i", basis: "sed -n '1p' docs/framework.md" },
    { command: "sed -n '1p' docs/framework.md --in-place", basis: "sed -n '1p' docs/framework.md" },
    // tail
    { command: 'tail -f docs/framework.md', basis: 'tail -n 5 docs/framework.md' },
    { command: 'tail -F docs/framework.md', basis: 'tail -n 5 docs/framework.md' },
    { command: 'tail --pid 1 docs/framework.md', basis: 'tail -n 5 docs/framework.md' },
    { command: 'tail -n 5 docs/framework.md -f', basis: 'tail -n 5 docs/framework.md' },
    { command: 'tail -c 5 docs/framework.md', basis: 'tail -n 5 docs/framework.md' },
    { command: 'tail -n x docs/framework.md', basis: 'tail -n 5 docs/framework.md' },
    { command: 'tail -n 12345678 docs/framework.md', basis: 'tail -n 1234567 docs/framework.md' },
    // wc
    { command: 'wc --files0-from=f', basis: 'wc -l docs/framework.md' },
    { command: 'wc --lines docs/framework.md', basis: 'wc -l docs/framework.md' },
    { command: 'wc -L docs/framework.md', basis: 'wc -l docs/framework.md' },
    { command: 'wc -lx docs/framework.md', basis: 'wc -lw docs/framework.md' },
    { command: 'wc -l docs/framework.md -c', basis: 'wc -l docs/framework.md' },
    // head
    { command: 'head -c 5 docs/framework.md', basis: 'head -n 5 docs/framework.md' },
    { command: 'head -n -5 docs/framework.md', basis: 'head -n 5 docs/framework.md' },
    { command: 'head -n 5x docs/framework.md', basis: 'head -n 5 docs/framework.md' },
    { command: 'head -n 12345678 docs/framework.md', basis: 'head -n 1234567 docs/framework.md' },
    { command: 'head -n 5 docs/framework.md -v', basis: 'head -n 5 docs/framework.md' },
    // ls
    { command: 'ls -la /', basis: 'ls -la docs' },
    { command: 'ls -la ~', basis: 'ls -la docs' },
    { command: 'ls -la ../x', basis: 'ls -la docs' },
    { command: 'ls -la docs/../..', basis: 'ls -la docs' },
    { command: 'ls --hyperlink docs', basis: 'ls -la docs' },
    { command: 'ls -lax docs', basis: 'ls -la docs' },
    { command: 'ls -la docs -x', basis: 'ls -la docs' },
    { command: "ls -la '*.md'", basis: 'ls -la docs' },
    { command: 'ls -la *.md', basis: 'ls -la docs' },
    // a path that git does not track, or that is a glob or an expanded word
    { command: 'head -n 5 .env', basis: 'head -n 5 docs/framework.md' },
    { command: 'wc -l .env.local', basis: 'wc -l docs/framework.md' },
    { command: 'head -n 5 docs/onbekend.md', basis: 'head -n 5 docs/framework.md' },
    { command: 'head -n 5 /etc/passwd', basis: 'head -n 5 docs/framework.md' },
    { command: 'head -n 5 ~/.ssh/id_rsa', basis: 'head -n 5 docs/framework.md' },
    { command: 'head -n 5 ../x', basis: 'head -n 5 docs/framework.md' },
    { command: 'head docs/*.md', basis: 'head docs/a.md' },
    { command: "head 'docs/*.md'", basis: 'head docs/a.md' },
    { command: 'wc -l docs/*.md', basis: 'wc -l docs/a.md' },
    { command: 'head -n 5 "$X"', basis: 'head -n 5 docs/framework.md' },
    // as a filter: the same option rules, and a path must still be tracked
    { command: 'git log | head -c 5', basis: 'git log | head -n 5' },
    { command: 'git log | tail -f', basis: 'git log | tail -n 5' },
    { command: "git log | sed -n '1w x'", basis: "git log | sed -n '1p'" },
    { command: 'git log | wc -x', basis: 'git log | wc -l' },
    { command: 'git log | head -n 5 .env', basis: 'git log | head -n 5' },
  ])('rolhek-lezen/AC-11: $command → deny', ({ command, basis }) => {
    afwijzing(basis, command, { role: REVIEWER });
  });

  test('rolhek-lezen/AC-11: ctx.gevolgd is called once, with all path arguments of the command', () => {
    const lees = leesContext();
    expect(verdictLees('wc -l docs/framework.md && head -n 5 docs/a.md', REVIEWER, lees)).toBe('allow');
    expect(lees.gevolgdAanroepen).toHaveLength(1);
    const paden = (lees.gevolgdAanroepen[0] ?? []).map(relatief);
    expect(paden).toContain('docs/framework.md');
    expect(paden).toContain('docs/a.md');
    expect(paden).not.toContain('-l');
    expect(paden).not.toContain('-n');
  });

  test('rolhek-lezen/AC-11: without ctx.gevolgd no path counts as tracked (fails closed)', () => {
    expect(verdictLees('head -n 5 docs/framework.md', REVIEWER)).toBe('allow');
    expect(verdict('head -n 5 docs/framework.md', REVIEWER)).toBe('deny');
  });
});

// The entry: `rolhekContext` builds the ctx of `rails/hooks/rolhek.mjs`. `gevolgd` reads the index with one
// `git --literal-pathspecs ls-files -s -- <paden>`, after the realpath of each path.
describe('rolhek-lezen/AC-11: the hook entry reports only tracked regular files (ctx.gevolgd)', () => {
  const dirs: string[] = [];

  function git(cwd: string, ...args: string[]) {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
    if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  }

  function schrijf(dir: string, rel: string, inhoud: string) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), inhoud);
  }

  /** A repo with regular tracked files, tracked links to the outside and a link to an untracked `.env`. */
  function gevolgdeRepo(): string {
    const basis = realpathSync(mkdtempSync(path.join(tmpdir(), 'rolhek-lezen-')));
    dirs.push(basis);
    const dir = path.join(basis, 'repo');
    const buiten = path.join(basis, 'outside');
    schrijf(dir, '.claude/gates.json', readFileSync('.claude/gates.json', 'utf8'));
    schrijf(dir, 'docs/framework.md', 'x\n');
    schrijf(dir, 'docs/uitvoerbaar.sh', 'x\n');
    chmodSync(path.join(dir, 'docs/uitvoerbaar.sh'), 0o755);
    schrijf(dir, '-dash.md', 'x\n');
    schrijf(dir, 'mapl/f.md', 'x\n');
    schrijf(dir, '.env', 'SECRET=1\n');
    schrijf(dir, 'untracked.md', 'x\n');
    schrijf(buiten, 'id_rsa', 'key\n');
    schrijf(buiten, 'f.md', 'x\n');
    symlinkSync(path.join(buiten, 'id_rsa'), path.join(dir, 'ssh-link'));
    symlinkSync('.env', path.join(dir, 'env-link'));
    git(dir, 'init', '-q', '-b', 'main');
    git(dir, 'add', '--', '.claude/gates.json', 'docs', '-dash.md', 'mapl', 'ssh-link', 'env-link');
    git(dir, 'commit', '-q', '-m', 'base');
    // The tracked `mapl/f.md` is in the index, but on disk the directory is a link to the outside.
    rmSync(path.join(dir, 'mapl'), { recursive: true });
    symlinkSync(buiten, path.join(dir, 'mapl'));
    return dir;
  }

  const gevolgdVan = (dir: string) => (paden: readonly string[]) => {
    const context = rolhekContext(dir, dir);
    const functie: unknown = Reflect.get(context, 'gevolgd');
    expect(typeof functie, 'rolhekContext provides ctx.gevolgd').toBe('function');
    if (typeof functie !== 'function') return null;
    const resultaat: unknown = Reflect.apply(functie, context, [paden]);
    return resultaat;
  };

  function telt(resultaat: unknown, pad: string): 'counts' | 'does not count' {
    const lijst: unknown[] = resultaat instanceof Set ? [...resultaat] : Array.isArray(resultaat) ? resultaat : [];
    return lijst.includes(pad) ? 'counts' : 'does not count';
  }

  beforeEach(() => {
    Reflect.deleteProperty(process.env, 'RAILS_ANKER');
  });
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  test.each([
    { pad: 'docs/framework.md', uitslag: 'counts' },
    { pad: 'docs/uitvoerbaar.sh', uitslag: 'counts' },
    { pad: '-dash.md', uitslag: 'counts' },
    { pad: 'untracked.md', uitslag: 'does not count' },
    { pad: '.env', uitslag: 'does not count' },
    { pad: 'ssh-link', uitslag: 'does not count' },
    { pad: 'env-link', uitslag: 'does not count' },
    { pad: 'mapl/f.md', uitslag: 'does not count' },
    { pad: 'docs', uitslag: 'does not count' },
    { pad: 'docs/*.md', uitslag: 'does not count' },
    { pad: ':(top)docs/framework.md', uitslag: 'does not count' },
    { pad: 'does-not-exist.md', uitslag: 'does not count' },
  ])('rolhek-lezen/AC-11: entry, $pad $uitslag as tracked', ({ pad, uitslag }) => {
    expect(telt(gevolgdVan(gevolgdeRepo())([pad]), pad)).toBe(uitslag);
  });

  test('rolhek-lezen/AC-11: entry, one call with several paths reports exactly the tracked regular files', () => {
    const paden = ['docs/framework.md', '-dash.md', '.env', 'ssh-link', 'env-link', 'mapl/f.md', 'docs'];
    const resultaat = gevolgdVan(gevolgdeRepo())(paden);
    expect(paden.filter((pad) => telt(resultaat, pad) === 'counts')).toStrictEqual(['docs/framework.md', '-dash.md']);
  });

  test('rolhek-lezen/AC-11: entry, if the git call fails no path counts as tracked', () => {
    const dir = gevolgdeRepo();
    expect(telt(gevolgdVan(dir)(['docs/framework.md']), 'docs/framework.md')).toBe('counts');
    rmSync(path.join(dir, '.git'), { recursive: true });
    expect(telt(gevolgdVan(dir)(['docs/framework.md']), 'docs/framework.md')).toBe('does not count');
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
    expect(verdictLees(command, REVIEWER)).toBe('allow');
  });

  test.each([
    { command: 'git log | head -n 5 | node', basis: 'git log | head -n 5' },
    { command: 'git log | head -n 5 | sh', basis: 'git log | head -n 5' },
    { command: 'git log | head -n 5 | xargs rm', basis: 'git log | head -n 5' },
    { command: 'git log | head -n 5 | tee x', basis: 'git log | head -n 5' },
    { command: 'git ls-files | xargs rm', basis: 'git ls-files | wc -l' },
    { command: 'git log && node x.js', basis: 'git log && git status' },
    { command: 'git log; touch x', basis: 'git log; git status' },
    { command: 'git log || touch x', basis: 'git log || git status' },
    { command: 'git log | head -n 5 > x', basis: 'git log | head -n 5' },
    { command: 'git log | head -n 5 2>/dev/null', basis: 'git log | head -n 5' },
    { command: 'git log | head -n 5 &', basis: 'git log | head -n 5' },
    { command: 'git log |& head -n 5', basis: 'git log | head -n 5' },
    { command: 'git log &', basis: 'git log' },
    { command: '( git log )', basis: 'git log' },
    { command: '{ git log; }', basis: 'git log' },
    // A separator directly after `)` may not hide the grouping.
    { command: '( git log; )', basis: 'git log' },
    { command: '( git log; ) &', basis: 'git log' },
    { command: '( git log; ) |& head -n 5', basis: 'git log' },
    { command: 'wc -l < .env', basis: 'wc -l docs/framework.md' },
    { command: 'wc -l docs/framework.md < .env', basis: 'wc -l docs/framework.md' },
    { command: 'wc -l <<< x', basis: 'wc -l docs/framework.md' },
    { command: 'wc -l <<EOF\nx\nEOF', basis: 'wc -l docs/framework.md' },
    { command: 'wc -l <&3', basis: 'wc -l docs/framework.md' },
    { command: 'wc -l docs/framework.md 2>/dev/null', basis: 'wc -l docs/framework.md' },
  ])('rolhek-lezen/AC-12: $command → deny', ({ command, basis }) => {
    afwijzing(basis, command, { role: REVIEWER });
  });

  test.each([
    { command: 'git log | node', segment: 'node' },
    { command: 'git log | xargs rm', segment: 'xargs rm' },
    { command: 'git status && touch x', segment: 'touch x' },
  ])('rolhek-lezen/AC-12: the refusal of $command names the refused segment', ({ command, segment }) => {
    expect(verdictLees('git log | head -n 5', REVIEWER)).toBe('allow');
    const tekst = meldingLees(command, REVIEWER);
    expect(tekst).toContain(`read only (\`${segment}\` is not allowed; framework §8)`);
    expect(tekst).toContain('use the Grep tool');
  });
});

describe('rolhek-lezen/AC-13 and rolhek-lezen/AC-14: git worktree, branch, tag, ls-tree, cat-file and rev-parse', () => {
  const LS_TREE_VLAGGEN = [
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
  const REV_PARSE_VLAGGEN = [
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
    ...LS_TREE_VLAGGEN.map((vlag) => `git ls-tree ${vlag} HEAD`),
    'git cat-file -s HEAD:docs/x.md',
    'git cat-file -t HEAD',
    'git cat-file -e HEAD:docs/x.md',
    'git cat-file -p HEAD:docs/x.md',
    'git cat-file -p stash^3:.env',
    'git rev-parse HEAD',
    'git rev-parse HEAD~1 origin/main',
    ...REV_PARSE_VLAGGEN.map((vlag) => `git rev-parse ${vlag}`),
  ])('rolhek-lezen/AC-13 and rolhek-lezen/AC-14: allowed: %s', (command) => {
    expect(verdictLees(command, REVIEWER)).toBe('allow');
  });

  test.each([
    // git worktree
    ...['add ../x', 'remove ../x', 'prune', 'move a b', 'lock ../x', 'unlock ../x', 'repair'].map((deel) => ({
      command: `git worktree ${deel}`,
      basis: 'git worktree list',
    })),
    { command: 'git worktree list --verbose', basis: 'git worktree list --porcelain' },
    { command: 'git worktree list --porcelain -z', basis: 'git worktree list --porcelain' },
    // git branch: a separate word makes a branch; write options
    { command: 'git branch foo', basis: 'git branch -r' },
    { command: 'git branch -r foo', basis: 'git branch -r' },
    ...['-d foo', '-D foo', '-m a b', '-M a b', '-c a b', '-C a b', '-f foo', '-u origin/main', '--delete foo'].map(
      (deel) => ({ command: `git branch ${deel}`, basis: 'git branch -r' }),
    ),
    ...['--move a b', '--copy a b', '--force foo', '--set-upstream-to=origin/main', '--unset-upstream'].map((deel) => ({
      command: `git branch ${deel}`,
      basis: 'git branch -r',
    })),
    { command: 'git branch --edit-description', basis: 'git branch -r' },
    { command: 'git branch --track foo', basis: 'git branch -r' },
    // the pattern rule of --list: characters from [A-Za-z0-9_./*-], a glob character quoted
    { command: 'git branch --list chore/*', basis: "git branch --list 'chore/*'" },
    { command: "git branch --list 'a b'", basis: "git branch --list 'a-b'" },
    { command: "git branch --list 'a;b'", basis: "git branch --list 'a-b'" },
    { command: "git branch --list '$X'", basis: "git branch --list 'X'" },
    { command: 'git branch --list "$X"', basis: 'git branch --list X' },
    { command: 'git branch --merged', basis: 'git branch --merged HEAD' },
    { command: 'git branch --merged ../x', basis: 'git branch --merged origin/main' },
    { command: 'git branch --contains /tmp', basis: 'git branch --contains HEAD' },
    // git tag: a separate word makes a tag
    { command: 'git tag v1', basis: 'git tag --list' },
    { command: 'git tag --contains HEAD v1', basis: 'git tag --contains HEAD' },
    ...['-d v1', '-a v1', '-s v1', '-f v1', '-m x v1', '-F f v1', '--delete v1'].map((deel) => ({
      command: `git tag ${deel}`,
      basis: 'git tag --list',
    })),
    { command: 'git tag --list v*', basis: "git tag --list 'v*'" },
    { command: 'git tag --points-at ../x', basis: 'git tag --points-at HEAD' },
    // git ls-tree, git cat-file, git rev-parse
    { command: 'git ls-tree --format=%(path) HEAD docs', basis: 'git ls-tree HEAD docs' },
    { command: 'git ls-tree --format %(path) HEAD docs', basis: 'git ls-tree HEAD docs' },
    { command: 'git ls-tree -z HEAD docs', basis: 'git ls-tree HEAD docs' },
    { command: 'git ls-tree ../x docs', basis: 'git ls-tree HEAD docs' },
    { command: "git ls-tree HEAD ':!docs'", basis: 'git ls-tree HEAD docs' },
    { command: 'git ls-tree HEAD ../x', basis: 'git ls-tree HEAD docs' },
    ...['--batch', '--batch-check', '--batch-command', '--batch-all-objects'].map((vlag) => ({
      command: `git cat-file ${vlag}`,
      basis: 'git cat-file -p HEAD:docs/x.md',
    })),
    { command: 'git cat-file --textconv HEAD:docs/x.md', basis: 'git cat-file -p HEAD:docs/x.md' },
    { command: 'git cat-file --filters HEAD:docs/x.md', basis: 'git cat-file -p HEAD:docs/x.md' },
    { command: 'git cat-file -s -t HEAD', basis: 'git cat-file -s HEAD' },
    { command: 'git cat-file HEAD:docs/x.md', basis: 'git cat-file -p HEAD:docs/x.md' },
    { command: 'git cat-file -p HEAD HEAD~1', basis: 'git cat-file -p HEAD' },
    { command: 'git cat-file -p ../x', basis: 'git cat-file -p HEAD:docs/x.md' },
    { command: 'git cat-file -p /etc/passwd', basis: 'git cat-file -p HEAD:docs/x.md' },
    { command: 'git cat-file -p HEAD:../x', basis: 'git cat-file -p HEAD:docs/x.md' },
    ...['--parseopt', '--sq-quote', '--local-env-vars', '--git-path HEAD', '--git-dir'].map((vlag) => ({
      command: `git rev-parse ${vlag}`,
      basis: 'git rev-parse HEAD',
    })),
    { command: 'git rev-parse ../x', basis: 'git rev-parse HEAD' },
  ])('rolhek-lezen/AC-13 and rolhek-lezen/AC-14: $command → deny', ({ command, basis }) => {
    afwijzing(basis, command, { role: REVIEWER });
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
    expect(verdictLees(command, REVIEWER, leesContext(WERKMAPPEN))).toBe('allow');
  });

  test.each([
    { command: 'git -C /tmp status', basis: 'git -C /wt/ander status' },
    { command: 'git -C ~ status', basis: 'git -C /wt/ander status' },
    { command: 'git -C ../ander-project log', basis: 'git -C /repo log' },
    { command: 'git -C "$X" status', basis: 'git -C /wt/ander status' },
    { command: 'git -C `pwd` status', basis: 'git -C /wt/ander status' },
    { command: 'git -C docs diff', basis: 'git -C /repo diff' },
    { command: 'git -C /wt/ander/src status', basis: 'git -C /wt/ander status' },
    { command: 'git -C /wt/ander -C /repo status', basis: 'git -C /wt/ander status' },
    { command: 'git -C /wt/ander -c core.pager=x log', basis: 'git -C /wt/ander log' },
    { command: 'git -C /wt/ander --git-dir=/tmp/x status', basis: 'git -C /wt/ander status' },
    { command: 'git -C /wt/ander --work-tree=/tmp/x status', basis: 'git -C /wt/ander status' },
    { command: 'git -C /wt/ander worktree add x', basis: 'git -C /wt/ander worktree list' },
    { command: 'git -C /wt/ander checkout x', basis: 'git -C /wt/ander status' },
    { command: 'git -C /tmp grep -n -e x', basis: 'git -C /wt/ander grep -n -e x' },
  ])('rolhek-lezen/AC-15: $command → deny', ({ command, basis }) => {
    afwijzing(basis, command, { role: REVIEWER, werkmappen: WERKMAPPEN });
  });

  test('rolhek-lezen/AC-15: a relative path is resolved against the working directory of the segment', () => {
    const lees = leesContext(WERKMAPPEN);
    const { context } = lees;
    const payload = { tool_name: 'Bash', tool_input: { command: 'git -C .. status' }, agent_type: REVIEWER };
    const vanuitDocs = { ...context, cwd: '/repo/docs' };
    expect(uitslagVan(decide({ ...payload, tool_input: { command: 'git -C /repo status' } }, vanuitDocs))).toBe(
      'allow',
    );
    expect(uitslagVan(decide(payload, vanuitDocs))).toBe('allow');
    expect(uitslagVan(decide({ ...payload, tool_input: { command: 'git -C . status' } }, vanuitDocs))).toBe('deny');
  });

  test.each([
    {
      naam: 'ctx.werkmappen fails',
      werkmappen: () => {
        throw new Error('git worktree list failed');
      },
    },
    { naam: 'ctx.werkmappen is missing', werkmappen: undefined },
  ])('rolhek-lezen/AC-15: without a list ($naam) only ctx.root counts', ({ werkmappen }) => {
    expect(verdictLees('git -C /repo log', REVIEWER, leesContext(werkmappen))).toBe('allow');
    expect(verdictLees('git -C /wt/ander status', REVIEWER, leesContext(werkmappen))).toBe('deny');
  });

  test('rolhek-lezen/AC-15: ctx.werkmappen is called only when a segment has git -C, at most once', () => {
    const zonder = leesContext(WERKMAPPEN);
    expect(verdictLees('git status', REVIEWER, zonder)).toBe('allow');
    expect(zonder.teller.werkmappen).toBe(0);
    const met = leesContext(WERKMAPPEN);
    expect(verdictLees('git -C /wt/ander status && git -C /repo log', REVIEWER, met)).toBe('allow');
    expect(met.teller.werkmappen).toBe(1);
  });
});

// The entry against real git: `rolhekContext(...).werkmappen()` reads `git worktree list --porcelain`.
describe('rolhek-lezen/AC-15: the hook entry reports the worktrees of the repository (ctx.werkmappen)', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  function git(cwd: string, ...args: string[]) {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
    if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  }

  /** A repo `repo` with a second worktree `ander` next to it (both under a temporary directory, with realpath). */
  function repoMetWerkmap() {
    const basis = realpathSync(mkdtempSync(path.join(tmpdir(), 'rolhek-worktrees-')));
    dirs.push(basis);
    const root = path.join(basis, 'repo');
    const ander = path.join(basis, 'ander');
    mkdirSync(path.join(root, '.claude'), { recursive: true });
    writeFileSync(path.join(root, '.claude/gates.json'), readFileSync('.claude/gates.json', 'utf8'));
    git(root, 'init', '-q', '-b', 'main');
    git(root, 'add', '--', '.claude/gates.json');
    git(root, 'commit', '-q', '-m', 'base');
    git(root, 'worktree', 'add', '-q', '-b', 'feat/other', ander);
    return { basis, root, ander };
  }

  function werkmappenVan(root: string): unknown {
    const context = rolhekContext(root, root);
    const functie: unknown = Reflect.get(context, 'werkmappen');
    expect(typeof functie, 'rolhekContext provides ctx.werkmappen').toBe('function');
    return typeof functie === 'function' ? Reflect.apply(functie, context, []) : null;
  }

  test('rolhek-lezen/AC-15: ctx.werkmappen names the root and the second worktree from git worktree list', () => {
    const { root, ander } = repoMetWerkmap();
    const lijst = werkmappenVan(root);
    expect(lijst).toStrictEqual(expect.arrayContaining([root, ander]));
  });

  test('rolhek-lezen/AC-15: without .git (git fails) only the root counts', () => {
    const { root } = repoMetWerkmap();
    expect(werkmappenVan(root)).toStrictEqual(expect.arrayContaining([root]));
    rmSync(path.join(root, '.git'), { recursive: true });
    expect(werkmappenVan(root)).toStrictEqual([root]);
  });

  test('rolhek-lezen/AC-15: a prunable worktree (directory removed) does not count as root', () => {
    const { root, ander } = repoMetWerkmap();
    expect(werkmappenVan(root)).toStrictEqual(expect.arrayContaining([ander]));
    rmSync(ander, { recursive: true });
    const lijst = werkmappenVan(root);
    expect(lijst).toStrictEqual(expect.arrayContaining([root]));
    expect(lijst).not.toStrictEqual(expect.arrayContaining([ander]));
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
    expect(verdictLees(command, REVIEWER)).toBe('allow');
  });

  test.each([
    { command: 'gh issue list --state open --web', basis: 'gh issue list --state open' },
    { command: 'gh issue list --state open -R x/y', basis: 'gh issue list --state open' },
    { command: 'gh issue list --state open --repo x/y', basis: 'gh issue list --state open' },
    { command: 'gh issue list --state open --search "$X"', basis: 'gh issue list --state open --search "x"' },
    { command: 'gh issue list --state open --search "$(id)"', basis: 'gh issue list --state open --search "x"' },
    { command: 'gh issue list --state open --search "a\tb"', basis: 'gh issue list --state open --search "a b"' },
    { command: "gh issue list --state open --jq 'env'", basis: 'gh issue list --state open --jq .title' },
    { command: 'gh issue list --state open --label "a b"', basis: 'gh issue list --state open --label x' },
    { command: 'gh issue list --state open x', basis: 'gh issue list --state open' },
    { command: 'gh issue list --search "$X"', basis: 'gh issue list --search "x"' },
    { command: 'gh issue list --state open && gh pr close 5', basis: 'gh issue list --state open' },
    { command: 'gh issue list --state open; gh pr edit 5 --add-label x', basis: 'gh issue list --state open' },
    { command: 'gh issue list --state open; gh pr merge 5', basis: 'gh issue list --state open' },
    { command: 'gh issue list --search "merge"', basis: 'gh issue list --search "is:merged"' },
  ])('rolhek-lezen/AC-16: $command → deny', ({ command, basis }) => {
    afwijzing(basis, command, { role: REVIEWER });
  });

  // Owner decision: the search text may not contain a qualifier `repo:`, `org:` or `user:` (another repository, also in
  // the middle of the value and in capitals); `is:merged` and `in:title` stay allowed.
  test.each([
    { command: 'gh issue list --search "repo:ander/x"', basis: 'gh issue list --search "ratchet in:title"' },
    { command: 'gh issue list --search "org:x"', basis: 'gh issue list --search "ratchet in:title"' },
    { command: 'gh issue list --search "user:x"', basis: 'gh issue list --search "ratchet in:title"' },
    { command: 'gh issue list --search "Repo:ander/x"', basis: 'gh issue list --search "ratchet in:title"' },
    { command: 'gh issue list --search "ORG:x"', basis: 'gh issue list --search "ratchet in:title"' },
    { command: 'gh issue list --search "User:x"', basis: 'gh issue list --search "ratchet in:title"' },
    { command: 'gh issue list --search "ratchet repo:a/b"', basis: 'gh issue list --search "ratchet in:title"' },
    {
      command: 'gh issue list --search "ratchet is:merged repo:a/b"',
      basis: 'gh issue list --search "ratchet is:merged"',
    },
  ])(
    'rolhek-lezen/AC-16: the search text with a qualifier to another repository: $command → deny',
    ({ command, basis }) => {
      afwijzing(basis, command, { role: REVIEWER });
    },
  );

  // The safety net from WS-04 also applies outside the reviewer list: the main session may run `gh issue list`, but no
  // merge after it.
  test('rolhek-lezen/AC-16: gh issue list; gh pr merge 5 stays refused for the main session by the safety net (WS-04)', () => {
    expect(verdictLees('gh issue list; gh issue view 5', undefined)).not.toBe('deny');
    expect(verdictLees('gh issue list; gh pr merge 5', undefined)).toBe('deny');
  });
});

const SUBAGENT_ROLLEN = ['developer', 'tester', 'architect', 'reviewer'];

describe('rolhek-lezen/AC-18: git grep for gh, api.github.com or git credential by a subagent', () => {
  describe.each(SUBAGENT_ROLLEN.map((role) => ({ role })))('$role', ({ role }) => {
    test.each([
      "git grep -n -F -e 'gh pr list' -- docs",
      "git grep -c -F -e 'api.github.com'",
      'git grep -e gh',
      "git grep -F -e 'git credential'",
      "git grep -n -F -e 'gh pr list' -- docs | head -n 5",
      "git grep -n -F -e 'gh pr list' -- docs && git log -3",
      'ls docs/gh',
    ])('rolhek-lezen/AC-18: allowed: %s', (command) => {
      expect(verdictLees(command, role)).toBe('allow');
    });

    test.each([
      { command: 'git credential fill', basis: "git grep -c -F -e 'git credential'" },
      { command: 'echo x | gh issue view 5', basis: 'gh issue view 5' },
      { command: 'git grep -e gh | sh', basis: 'git grep -e gh | head -n 5' },
      { command: 'curl https://api.github.com/user', basis: "git grep -c -F -e 'api.github.com'" },
      { command: 'git grep -e "$(gh auth token)"', basis: 'git grep -e gh' },
      { command: "git grep -F -e 'gh pr merge'", basis: "git grep -F -e 'gh pr list'" },
      { command: "git grep -n -F -e 'gh pr list' -- docs # x", basis: "git grep -n -F -e 'gh pr list' -- docs" },
      {
        command: "git grep -n -F -e 'gh pr list' -- docs && echo done",
        basis: "git grep -n -F -e 'gh pr list' -- docs && git log -3",
      },
      { command: "git grep -n -F -e 'gh pr list' -- /home/x/.config", basis: "git grep -n -F -e 'gh pr list' -- docs" },
      {
        command: "git grep -n --context=3 -F -e 'gh pr list' -- docs",
        basis: "git grep -n -C 3 -F -e 'gh pr list' -- docs",
      },
      { command: "git grep --no-index -n -F -e 'gh pr list' -- docs", basis: "git grep -n -F -e 'gh pr list' -- docs" },
      { command: 'cat ~/.config/gh/hosts.yml', basis: 'ls docs/gh' },
      { command: 'head -n 5 /home/x/.config/gh/hosts.yml', basis: 'head -n 5 docs/gh' },
      { command: 'ls ~/.config/gh', basis: 'ls docs/gh' },
      { command: 'git diff /dev/null /home/x/.config/gh/hosts.yml', basis: 'git diff docs/a docs/gh' },
      { command: 'git diff --no-index docs/gh docs/a', basis: 'git diff docs/gh docs/a' },
      { command: 'diff --from-file=/home/x/.config/gh/hosts.yml docs/gh', basis: 'ls docs/gh' },
      { command: 'grep -f/home/x/.config/gh/hosts.yml docs/gh', basis: 'ls docs/gh' },
      { command: 'git -C /home/x/.config/gh diff config.yml hosts.yml', basis: 'git diff config.yml hosts.yml' },
      { command: 'git --work-tree=/home/x/.config/gh diff a b', basis: 'git diff a b' },
    ])('rolhek-lezen/AC-18: $command → deny', ({ command, basis }) => {
      afwijzing(basis, command, { role });
    });

    test('rolhek-lezen/AC-18: a cwd outside the repo is refused, with the same command in the repo as base', () => {
      const command = "git grep -n -F -e 'gh pr list' -- docs";
      const payload = { tool_name: 'Bash', tool_input: { command }, agent_type: role };
      const { context } = leesContext();
      expect(uitslagVan(decide(payload, context))).toBe('allow');
      expect(uitslagVan(decide(payload, { ...context, cwd: '/elsewhere' }))).toBe('deny');
    });
  });

  test('rolhek-lezen/AC-18: the safety net for the main session and on merging does not change', () => {
    expect(verdictLees("git grep -F -e 'gh pr merge'", undefined)).toBe('deny');
    expect(verdictLees("git grep -F -e 'gh pr list'", undefined)).not.toBe('deny');
  });
});

describe('rolhek-lezen/AC-20: the other roles keep the read forms and writing stays closed', () => {
  const ANDERE_ROLLEN = [undefined, 'developer', 'tester', 'architect'].map((role) => ({
    role,
    naam: rolNaam(role),
  }));
  const LEESVORMEN = [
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

  describe.each(ANDERE_ROLLEN)('$naam', ({ role }) => {
    test.each(LEESVORMEN)('rolhek-lezen/AC-20: %s → without refusal', (command) => {
      expect(verdictLees(command, role, leesContext(WERKMAPPEN))).not.toBe('deny');
    });
  });

  test('rolhek-lezen/AC-20: git checkout <ref> -- <spec> by the tester stays refused (writing)', () => {
    const basis = 'git diff origin/main -- docs/template/specs/x.md';
    expect(verdictLees(basis, 'tester')).not.toBe('deny');
    expect(verdictLees('git checkout origin/main -- docs/template/specs/x.md', 'tester')).toBe('deny');
  });
});

// rolhek-lezen/AC-21: the reviewer reads PR and CI data with `gh api` (GET, a fixed list of endpoints of its own
// repository, only `--paginate` and `--jq <filter>`). The endpoint is quoted as a whole (without quotes `gh api` gave
// HTTP 401 in the cloud). The read recipes come from docs/operations/recepten.md via scripts/kit/recepten.mjs, not
// retyped.
describe('rolhek-lezen/AC-21: gh api with GET on a fixed list of endpoints for the reviewer', () => {
  const REPO = 'repos/{owner}/{repo}';
  const SHA = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
  const BASIS = `gh api "${REPO}/pulls/5"`;
  const PADEN = [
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
  const endpoints = PADEN.flatMap((pad) => [pad, ...QUERIES.map((q) => `${pad}${q}`)]).flatMap((pad) => [
    `"${REPO}/${pad}"`,
    `'${REPO}/${pad}'`,
  ]);
  const zoeken = [
    '"search/issues?q=repo:{owner}/{repo}+is:issue+ratchet"',
    "'search/issues?q=repo:{owner}/{repo}+is:issue+ratchet'",
    '"search/issues?q=repo:{owner}/{repo}+is:open+label:leerpunt+ratchet-x"',
    '"search/issues?q=REPO:{owner}/{repo}+ratchet"',
  ];

  // The read recipes of the card with the placeholders filled in; only `gh api` without -X, -F or -f. A row that the card
  // itself gives to every role except the reviewer (the bare repository read) is not the reviewer's.
  const recepten = receptRijen(readFileSync('docs/operations/recepten.md', 'utf8'))
    .filter(({ taak }) => !taak.includes('except the reviewer'))
    .flatMap(({ lokaal, cloud }) => [lokaal, cloud])
    .flatMap((cel) => [...cel.matchAll(/`([^`]+)`/g)].map((m) => m[1] ?? ''))
    .filter((commando) => commando.startsWith('gh api ') && !/\s-[XFf]\s/.test(commando))
    .map((commando) =>
      commando
        .replace(/<nr>/g, '5')
        .replace(/<(?:run-id|job-id)>/g, '123')
        .replace(/<(?:volledige-)?sha>/g, SHA)
        .replace(/<zoekwoord>/g, 'ratchet')
        // CHANGED (issue-leerpunt/AC-9, R-TEST-02): the lesson reads of the card name the template repo.
        .replace(/<template\.repository>/g, String(ctx.config.template?.repository))
        .replace(/<term>/g, 'ratchet')
        .replace(/<n>/g, '5'),
    );

  const positief: string[] = [
    ...[...endpoints, ...zoeken].map((e) => `gh api ${e}`),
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
    `gh api ${zoeken[0] ?? ''} --jq '.items[] | {number, title, state}'`,
    ...recepten,
  ];

  test('rolhek-lezen/AC-21: the recipes from the card are found (no silently empty list)', () => {
    expect(recepten.length, recepten.join('\n')).toBeGreaterThanOrEqual(9);
    expect(recepten.filter((r) => /<[a-z-]+>/.test(r.replace(/'[^']*'/g, '')))).toStrictEqual([]);
  });

  test('rolhek-lezen/AC-21: the reviewer may use every positive form', () => {
    const geweigerd = positief.filter((command) => verdict(command, REVIEWER) !== 'allow');
    expect(geweigerd).toStrictEqual([]);
  });

  test('rolhek-lezen/AC-21: an unknown subagent gets the same positive forms', () => {
    const geweigerd = positief.filter((command) => verdict(command, 'ad-hoc-reader') !== 'allow');
    expect(geweigerd).toStrictEqual([]);
  });

  const AFWIJZINGEN: { name: string; command: string }[] = [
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

  test.each(AFWIJZINGEN)('rolhek-lezen/AC-21: $name → deny', ({ command }) => {
    expect(verdict(BASIS, REVIEWER), `base: ${BASIS}`).toBe('allow');
    expect(verdict(command, REVIEWER), command).toBe('deny');
    expect(verdict(command, 'ad-hoc-reader'), `unknown subagent: ${command}`).toBe('deny');
  });

  test('rolhek-lezen/AC-21: a refused form names the quoted endpoint form and --paginate and --jq', () => {
    const melding = run(`gh api ${REPO}/pulls/5`, REVIEWER).deny.join('\n');
    expect(melding).toMatch(/["']repos\/\{owner\}\/\{repo\}\//);
    expect(melding).toContain('--paginate');
    expect(melding).toContain('--jq');
  });

  // The outcome per role on main (found by running the forms before the change): AC-21 changes nothing for them.
  const ZONDER_REVIEWER = [undefined, 'architect', 'developer', 'tester'] as const;

  test.each(ZONDER_REVIEWER)('rolhek-lezen/AC-21: %s gets the same verdict as on main', (role) => {
    // Measured on main: main session, architect, developer and tester get every positive form allowed (`allow`).
    const afwijkend = positief.filter((command) => verdict(command, role) !== 'allow');
    expect(afwijkend).toStrictEqual([]);
  });
});
