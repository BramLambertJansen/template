import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { inKooi } from '../../scripts/kit/kooi.mjs';
import { vermogen } from '../setup/vermogen.ts';
import { onlyReplacedIssue } from '../support/replaced-issue.ts';

const ctx = {
  root: '/repo',
  cwd: '/repo',
  config: loadConfig(readFileSync('.claude/gates.json', 'utf8')),
  read: () => null,
  committed: () => false,
  isDir: () => false,
  branch: 'feat/example',
};

function run(command: string, role?: string) {
  return decide(
    { tool_name: 'Bash', tool_input: { command }, ...(role === undefined ? {} : { agent_type: role }) },
    ctx,
  );
}

// github-route/AC-16 (R-TEST-02): the porcelain reads and `gh pr create` are refused for every role (asserted in
// rolhek-github-route-replaced.test.ts). Cases that test something else use `gh api` or `gh pr close`.
// CHANGED (issue-leerpunt/AC-1, R-TEST-02): `gh issue` reads are replaced forms too; the cases move to `gh api`.
const SUBAGENTS = ['developer', 'tester', 'architect', 'docs'];

const SUBAGENT_DENIED = [
  'gh pr reopen 1',
  "gh alias set pc 'pr create'",
  'gh pc',
  'gh auth token',
  'curl -H "Authorization: token $(gh auth token)" https://api.github.com/repos/o/r/pulls -X POST',
  'gh pr edit 1 --base x',
  'gh pr comment 1 -b x',
  'gh workflow run x',
  'gh run rerun 1',
  'gh label create x',
  'gh secret set X',
  'gh extension install x',
  'gh api repos/o/r/issues -f title=x',
  'gh api -X PATCH repos/o/r',
  "gh api graphql -f query='query { viewer { login } }'",
  'gh api graphql -f "query=query { viewer { login } }"',
];

const SUBAGENT_ALLOWED = ['gh api repos/o/r/issues/1', 'gh api repos/o/r/issues', 'gh api repos/o/r/pulls/1'];

const ALL_ROLES_DENIED = [
  "gh api /graphql -f query='mutation{mergePullRequest(input:{})}'",
  "gh api https://api.github.com/graphql -f query='mutation{mergePullRequest(input:{})}'",
  "gh api graphql -f query=$'\\x6dutation{mergePullRequest}'",
  'gh api graphql -f query="$(cat q)"',
  'gh api graphql -F query=@q.graphql',
  'gh api graphql --input q.json',
  'EP=repos/o/r/pulls/1/merge; gh api -X PUT "$EP"',
  'gh api -X PUT /repos/o/r/pulls/1/merge',
  'gh api -X PUT https://api.github.com/repos/o/r/pulls/1/merge',
  // self-review and label, per SELF_REVIEW_API
  'gh api -X POST repos/o/r/pulls/1/reviews -f event=APPROVE',
  'gh api -X POST /repos/o/r/pulls/1/reviews -f event=APPROVE',
  'gh api -X POST https://api.github.com/repos/o/r/pulls/1/reviews -f event=APPROVE',
  'gh api -X POST repos/o/r/issues/1/labels -f labels[]=gate-wijziging',
  'gh api -X POST https://api.github.com/repos/o/r/issues/1/labels -f labels[]=x',
  'gh api -X POST repos/o/r/statuses/abc -f state=success',
  "gh api /graphql -f query='mutation{addPullRequestReview(input:{})}'",
  "gh api https://api.github.com/graphql -f query='mutation{addLabelsToLabelable(input:{})}'",
  "gh api graphql -f query='mutation{addPullRequestReview(input:{})}'",
  'EP=repos/o/r/issues/1/labels; gh api -X POST "$EP" -f labels[]=x',
];

describe('gh-allowlist for subagents', () => {
  describe.each(SUBAGENTS)('%s', (role) => {
    test.each(SUBAGENT_DENIED)('refused: %s', (command) => {
      expect(run(command, role).deny.length).toBeGreaterThan(0);
    });
    test.each(SUBAGENT_ALLOWED)('allowed: %s', (command) => {
      expect(run(command, role).deny).toEqual([]);
    });
  });
});

describe('gh bypasses that are closed for every role', () => {
  test.each(ALL_ROLES_DENIED)('subagent: %s', (command) => {
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
  });
  test.each(ALL_ROLES_DENIED)('main session: %s', (command) => {
    expect(run(command).deny.length).toBeGreaterThan(0);
  });
});

describe('pnpm format via options and broad formatters', () => {
  test.each([
    'pnpm -s format',
    'pnpm --dir . format',
    'pnpm -C . format',
    'pnpm exec prettier --write .',
    'npx prettier -w .',
    'pnpm exec eslint --fix .',
  ])('subagent refused: %s', (command) => {
    for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
  });

  test('targeted formatting with explicit paths stays allowed', () => {
    expect(run('pnpm exec prettier --write src/a.ts', 'developer').deny).toEqual([]);
  });

  test('the main session keeps an ask on pnpm -s format', () => {
    const decision = run('pnpm -s format');
    expect(decision.ask.length).toBeGreaterThan(0);
    expect(decision.deny).toEqual([]);
  });
});

describe('review-omzeilingen: optieclusters, vlaggen, wrappers, tokens, brede formatters', () => {
  const ALL = [
    'gh api -iX PUT repos/o/r/pulls/1/merge',
    'gh api -XPUT repos/o/r/pulls/1/merge',
    'gh api --method=PUT repos/o/r/pulls/1/merge',
    'gh pr -R o/r merge 1 --auto',
    'gh -R o/r pr merge 1',
    'gh --repo o/r pr review 1 --approve',
    'gh --repo=o/r pr merge 1',
    "gh alias set m 'pr merge'",
    'gh alias import x',
    'gh m 1',
  ];
  const SUB = [
    'gh api -iX DELETE repos/o/r/git/refs/heads/x',
    'gh api --field x=y repos/o/r/issues',
    'gh api --raw-field x=y repos/o/r/issues',
    'gh api -F x=@- repos/o/r/issues',
    'env -u X gh pr close 1',
    'env GH_TOKEN=x gh pr close 1',
    'nice -n 5 gh pr close 1',
    'command gh pr close 1',
    '/usr/bin/gh pr close 1',
    'echo 1 | xargs gh pr merge',
    "bash -c 'gh pr close 1'",
    'sh -c "gh pr merge 1"',
    'curl -H @hdr "$U"',
    'curl -K cfg',
    'curl --config cfg',
    "printf 'host=github.com\\n' | git credential fill",
    'wget --header="Authorization: token x" https://api.github.com/x',
    'pnpm lint --fix',
    'pnpm run lint --fix',
    'git ls-files | xargs prettier --write',
    'xargs eslint --fix',
  ];

  test.each(ALL)('all roles: %s', (command) => {
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
    expect(run(command).deny.length).toBeGreaterThan(0);
  });
  test.each(SUB)('subagent: %s', (command) => {
    for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
  });
  test('subagent mag een letterlijke URL zonder token of config ophalen', () => {
    expect(run('curl https://example.com/x', 'developer').deny).toEqual([]);
  });
  test.each([
    "gh api graphql -f query='query($n:Int!){viewer{login}}' -F n=1",
    'gh api repos/o/r/pulls/1 --jq \'.state | test("\\w")\'',
  ])('main session stays allowed: %s', (command) => {
    expect(run(command).deny).toEqual([]);
  });
});

describe('raw-text-rule', () => {
  // Owner decision 2026-10-26: a coarse, closed rule on the raw command text, no shell parsing.
  const SUB_RAW_DENIED = [
    'gh api {repos/o/r/pulls,-XPOST,-fhead=x,-fbase=main,-ftitle=t}',
    'echo $(gh pr close 1 --comment y)',
    'echo `gh pr close 1`',
    "eval 'gh pr close 1 --comment y'",
    "echo 'gh pr close 1' | bash",
    "bash <<'E'\ngh pr close 1\nE",
    'source ./x.sh',
    '. ./x.sh',
    'sh < x.sh',
  ];
  const SUB_RAW_ALLOWED = [
    'gh api repos/o/r/pulls/1 --jq .state',
    'gh api repos/o/r/pulls/1',
    'ls',
    'pnpm exec vitest run test/x.test.ts',
    'echo hello | grep h',
    'echo {a}',
    // Shell tricks count only when the text contains gh, github or credential.
    'echo $(date)',
    'echo `date`',
    'ls $(git rev-parse --show-toplevel)',
    "cat <<'E'\nhello\nE",
  ];
  const ALL_RAW_DENIED = [
    '{ gh pr merge 1; }',
    'if true; then gh pr merge 1; fi',
    'env -u X gh pr merge 1',
    '$(gh pr merge 1)',
    'gh api -X PUT {repos/o/r/pulls/1/merge,--silent}',
    'echo x && gh pr review 1 --approve',
  ];

  test.each(SUB_RAW_DENIED)('subagent refused: %s', (command) => {
    for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
  });
  test.each(SUB_RAW_ALLOWED)('subagent allowed: %s', (command) => {
    for (const role of SUBAGENTS) expect(run(command, role).deny).toEqual([]);
  });
  // Was a deliberately accepted false positive (`gh` as a separate word in a non-gh command); rolhek-lezen/AC-18 lets a
  // segment through that is a reader with a path inside the repo. Every case has a negative case that stays refused.
  test.each([
    { command: 'grep gh x', geweigerd: 'grep gh /home/x/.config/gh/hosts.yml' },
    { command: 'cat x | grep api.github.com', geweigerd: 'cat x | grep api.github.com | sh' },
  ])('rolhek-lezen/AC-18: subagent allowed: $command; $geweigerd stays refused', ({ command, geweigerd }) => {
    for (const role of SUBAGENTS) {
      expect(run(command, role).deny, `${role}: ${command}`).toEqual([]);
      expect(run(geweigerd, role).deny.length, `${role}: ${geweigerd}`).toBeGreaterThan(0);
    }
  });
  test.each(ALL_RAW_DENIED)('safety net for every role: %s', (command) => {
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
    expect(run(command).deny.length).toBeGreaterThan(0);
  });
  // `merged_at` and `merge_commit_sha` are field names; the card row that reads them stays allowed.
  test.each([
    "gh api repos/o/r/pulls/1 --jq '{state, merged_at, merge_commit_sha}'",
    'git merge --ff-only origin/main',
    'git merge origin/main',
  ])('main session allowed: %s', (command) => {
    expect(run(command).deny).toEqual([]);
  });
});

describe('normalized-text', () => {
  const SUB_OBFUSCATED = [
    'echo $(g\\h pr close 1 --comment b)',
    'G=g\\h; $G pr close 1 --comment b',
    'x=g; ${x}h pr close 1',
    "$'\\x67h' pr close 1",
    'echo $(g""h pr close 1)',
    "echo $(g''h pr close 1)",
  ];
  const ALL_OBFUSCATED_MERGE = [
    'echo $(gh pr m\\erge 1)',
    'echo $(g""h pr merge 1)',
    'x=g; ${x}h pr merge 1',
    'gh pr mer""ge 1',
  ];
  // A non-literal command word: subagent deny; the main session gets deny or ask (both acceptable).
  const NON_LITERAL = ['$CMD pr view 1', '$(echo ls)'];
  const CURL_MERGE = [
    'curl -H "Authorization: bearer $T" https://api.github.com/graphql -d \'{"query":"mutation{mergePullRequest(input:{pullRequestId:\\"x\\"}){clientMutationId}}"}\'',
    'curl -H "Authorization: bearer $T" https://api.github.com/graphql -d \'{"query":"mutation{enablePullRequestAutoMerge(input:{pullRequestId:\\"x\\"}){clientMutationId}}"}\'',
    'curl -X PUT https://api.github.com/repos/o/r/pulls/1/merge',
  ];

  test.each(SUB_OBFUSCATED)('subagent: disguised gh name refused: %s', (command) => {
    for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
  });
  test.each(ALL_OBFUSCATED_MERGE)('all roles: disguised merge refused: %s', (command) => {
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
    expect(run(command).deny.length).toBeGreaterThan(0);
  });
  test.each(NON_LITERAL)('non-literal command word: %s', (command) => {
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
    const main = run(command);
    expect(main.deny.length + main.ask.length).toBeGreaterThan(0);
  });
  test.each(CURL_MERGE)('merging via curl refused for all roles: %s', (command) => {
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
    expect(run(command).deny.length).toBeGreaterThan(0);
  });

  test.each([
    "gh api repos/o/r/pulls/1 --jq '{state, merged_at, merge_commit_sha}'",
    'git merge --ff-only origin/main',
    'gh pr edit 1 --title "fix: x" --body-file /tmp/b.md',
    'echo "it\'s fine" | grep fine',
  ])('main session stays allowed: %s', (command) => {
    expect(run(command).deny).toEqual([]);
  });

  // Accepted false alarm: "merge " in a title hits the safety net. The fix: `--body-file` and a title without "merge ".
  test('accepted false alarm: "merge" in a PR title is refused', () => {
    expect(run('gh pr edit 1 --title "fix: merge conflict" --body-file x').deny.length).toBeGreaterThan(0);
  });
});

describe('substitutions-and-word-boundary', () => {
  test.each(['x=g; echo $(${x}h pr merge 1)', 'x=g; echo `${x}h pr merge 1`', 'echo $(echo $(gh pr merge 1))'])(
    'main session: the content of substitutions is checked: %s',
    (command) => {
      expect(run(command).deny.length).toBeGreaterThan(0);
    },
  );
  test.each(['x=g; echo `${x}h pr close 1 --comment b`', 'echo $(${x}h pr close 1)'])(
    'subagent: the content of substitutions is checked: %s',
    (command) => {
      for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
    },
  );
  test('all roles: a non-literal command word in a substitution', () => {
    expect(run('echo $($CMD x)', 'developer').deny.length).toBeGreaterThan(0);
    expect(run('echo $($CMD x)').deny.length).toBeGreaterThan(0);
  });
  test.each(['echo $(date)', 'ls $(git rev-parse --show-toplevel)', 'echo $(pwd)'])(
    'harmless substitutions stay allowed for main session and subagent: %s',
    (command) => {
      expect(run(command).deny).toEqual([]);
      expect(run(command, 'developer').deny).toEqual([]);
    },
  );

  // Word boundary: `gh` inside a path or file name is not a gh command.
  test.each([
    'pnpm test test/hooks/rolhek-gh-allowlist.test.ts',
    './node_modules/.bin/vitest run test/hooks/rolhek-gh-allowlist.test.ts',
    'cat docs/gh-notes.md',
    'ls high-gh',
  ])('subagent: gh in a path is no gh command: %s', (command) => {
    for (const role of ['developer', 'tester']) expect(run(command, role).deny).toEqual([]);
  });
  test('reviewer: git log on the branch fix/rolhek-gh-allowlist', () => {
    expect(run('git log fix/rolhek-gh-allowlist', 'reviewer').deny).toEqual([]);
  });
  test.each(['x; gh pr close 1', '(gh pr close 1)', 'echo|gh pr close 1'])(
    'subagent: gh after a separator stays refused: %s',
    (command) => {
      for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
    },
  );

  // Decision: the exception for commit messages is dropped (a self-repeating message let a real merge drop out of the
  // text). Accepted false alarm; the fix is `git commit -F <bestand>`.
  test.each([
    'git commit -m "fix(rolhek): block graphql merge mutations"',
    'git commit --message "merge conflict via gh solved"',
  ])('main session: commit message with merge/gh/graphql is refused: %s', (command) => {
    expect(run(command).deny.length).toBeGreaterThan(0);
  });
  // Via a file the text is not in the command, so this stays the working route.
  test('main session: git commit -F msg.txt stays allowed', () => {
    expect(run('git commit -F msg.txt').deny).toEqual([]);
  });
});

describe('round-5', () => {
  test.each([
    "git commit --allow-empty -m x; bash -cm 'gh pr merge 1'",
    'git commit -m x && sh -cm "gh pr merge 1"',
    '{ gh>/dev/null pr merge 1; }',
    'if gh</dev/null pr merge 1; then :; fi',
    '{ gh 2>/dev/null pr merge 1; }',
  ])('refused for every role: %s', (command) => {
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
    expect(run(command).deny.length).toBeGreaterThan(0);
  });

  // No commit message exception any more: accepted false alarm, the fix is `git commit -F <bestand>`.
  test.each(['git commit -m "fix: graphql merge note"', 'git commit -am "merge gh notes"'])(
    'main session: commit message with merge/gh/graphql is refused: %s',
    (command) => {
      expect(run(command).deny.length).toBeGreaterThan(0);
    },
  );

  // A self-repeating message may not let the real merge drop out of the text.
  test('refused for every role: a self-repeating commit message does not hide the merge', () => {
    const command = "bash -c 'gh pr merge 1'; git commit -m 'gh pr merge 1; git commit -m gh pr me'";
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
    expect(run(command).deny.length).toBeGreaterThan(0);
  });

  // Regression: without gh, merge or graphql in the message a plain commit stays allowed.
  test('main session: a plain commit message stays allowed', () => {
    expect(run('git commit -m "fix(ui): toast timers"').deny).toEqual([]);
  });
});

describe('round-7', () => {
  // Globs, tilde and xargs/find -exec make the command word non-literal: fail closed for every role.
  test.each([
    '/usr/bin/g[h] pr merge 1',
    '/usr/bin/g?  pr merge 1',
    '/usr/bin/g* pr merge 1',
    // A `~` in the command word counts as non-literal; refusing is right, also when the path does not exist.
    '~/bin/gh pr merge 1',
    'echo g | xargs -I% %h pr merge 1',
    "find /usr/bin -name 'g[h]' -exec {} pr merge 1 \\;",
    'C=g; eval "${C}h pr merge 1"',
    'C=g; bash -c "${C}h pr merge 1"',
  ])('refused for every role: %s', (command) => {
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
    expect(run(command).deny.length).toBeGreaterThan(0);
  });

  // Choice: subagents may not use xargs/find -exec with a command word; plain test commands
  // (`pnpm test`, `vitest run`, `git status`) do not need that and stay allowed (see below).
  test.each(['echo g | xargs -I% %h pr close 1 --comment b', 'find . -name x -exec {} \\;', 'ls | xargs cat'])(
    'subagent: xargs or find -exec with a command word refused: %s',
    (command) => {
      for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
    },
  );

  test.each(['find . -name "*.ts"', 'ls *.md', 'git status'])(
    'main session: plain commands stay allowed: %s',
    (command) => {
      expect(run(command).deny).toEqual([]);
    },
  );
  test('subagent: a test command without xargs stays allowed', () => {
    expect(run('pnpm test test/hooks/rolhek-gh-allowlist.test.ts', 'tester').deny).toEqual([]);
  });
});

describe('round-8', () => {
  // A glob command word after a shell keyword, `!`, `time`, `env`, `nice` or `command` is still a command word.
  test.each([
    '! /usr/bin/g[h] pr merge 1',
    'if /usr/bin/g[h] pr merge 1; then :; fi',
    'time -p /usr/bin/g[h] pr merge 1',
    'while /usr/bin/g? pr merge 1; do :; done',
    '{ /usr/bin/g[h] pr merge 1; }',
    'env -u X /usr/bin/g[h] pr merge 1',
    'nice -n 5 /usr/bin/g* pr merge 1',
    'command -p /usr/bin/g[h] pr merge 1',
  ])('refused for main session and developer: %s', (command) => {
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
    expect(run(command).deny.length).toBeGreaterThan(0);
  });

  // Regression: plain shell constructs without gh stay allowed.
  test.each([
    'if [ -f x ]; then echo ok; fi',
    '! git diff --quiet',
    'time pnpm test',
    '{ echo a; echo b; }',
    'env FOO=1 node scripts/x.mjs',
  ])('main session: stays allowed: %s', (command) => {
    expect(run(command).deny).toEqual([]);
  });
});

describe('round-9', () => {
  // Unknown wrappers and a gh glob as the argument of an arbitrary program: fail closed.
  test.each([
    'setsid /usr/bin/g[h] pr merge 1',
    'flock /tmp/l /usr/bin/g[h] pr merge 1',
    'watch -n1 /usr/bin/g[h] pr merge 1',
    'coproc /usr/bin/g[h] pr merge 1',
    'chroot / /usr/bin/g[h] pr merge 1',
    'unbuffer /usr/bin/g? pr merge 1',
    'parallel /usr/bin/g* ::: x',
    'echo 1 | xargs /usr/bin/g[h] pr merge',
    'foo /opt/x/g[h].exe pr merge 1',
  ])('refused for main session and developer: %s', (command) => {
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
    expect(run(command).deny.length).toBeGreaterThan(0);
  });

  // Regression: globs as an argument are not gh. `cat g*.txt` does not match `gh`, because `*.txt` requires the
  // extension .txt.
  test.each(['ls src/*.ts', 'grep -r foo docs/*.md', 'rm -f $TMPDIR/x*', 'cat g*.txt'])(
    'main session: stays allowed: %s',
    (command) => {
      expect(run(command).deny).toEqual([]);
    },
  );
});

describe('round-10', () => {
  // Brace expansion and POSIX classes in a glob that yield exactly `gh`.
  test.each([
    'setsid /usr/bin/{g..g}h pr merge 1',
    'ionice /usr/bin/g{h..h} pr merge 1',
    'taskset 1 /usr/bin/{g,x}h pr merge 1',
    'ionice /usr/bin/g[[=h=]] pr merge 1',
    'ionice /usr/bin/g[[:alpha:]] pr merge 1',
    'ionice /usr/bin/g[[.h.]] pr merge 1',
  ])('refused for main session and developer: %s', (command) => {
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
    expect(run(command).deny.length).toBeGreaterThan(0);
  });

  // Accepted false positive: a safety net needs no brace expander, so every brace expansion
  // with `,` or `..` after the first word is refused, also without gh.
  test.each(['echo {a,b}', 'echo {1..3}'])('refused for all roles (fail closed): %s', (command) => {
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
    expect(run(command).deny.length).toBeGreaterThan(0);
  });

  // Regression: `{` without `,` or `..` at the top level and `[[ ]]` stay allowed.
  test.each(['if [[ -n x ]]; then :; fi', 'node -e "console.log({a:1})"', "git log --format='%h %s'"])(
    'main session: stays allowed: %s',
    (command) => {
      expect(run(command).deny).toEqual([]);
    },
  );
});

describe('round-11', () => {
  // Rule: a word after the first position with `$` or backtick, plus a gh subcommand word as a separate word, is
  // refused.
  test.each([
    'G=g; ionice ${G}h pr merge 1',
    'G=g; taskset 1 ${G}h pr close 1 --comment b',
    'G=gh; nice $G api -X PUT repos/o/r/pulls/1/merge',
  ])('refused for main session and developer: %s', (command) => {
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
    expect(run(command).deny.length).toBeGreaterThan(0);
  });

  // Regression: `$` without a gh subcommand word stays allowed.
  test.each([
    'rm -f $TMPDIR/x*',
    'ls $(git rev-parse --show-toplevel)',
    'TMPDIR=$TMPDIR ./node_modules/.bin/vitest run test/x.test.ts',
    'echo $HOME',
    'cp $TMPDIR/a $TMPDIR/b',
  ])('main session and developer: stays allowed: %s', (command) => {
    expect(run(command, 'developer').deny).toEqual([]);
    expect(run(command).deny).toEqual([]);
  });

  // Accepted false positive: `run` is a gh subcommand word, so `$HOME` plus `run` is refused.
  test('accepted false positive: echo $HOME run is refused', () => {
    expect(run('echo $HOME run').deny.length).toBeGreaterThan(0);
  });
});

describe('round-12', () => {
  // Decision: when a word after the first word contains shell expansion, only a program from a fixed list
  // (echo, cat, ls, cp, rm, ...) is allowed. Otherwise: subagent deny, main session ask.
  test.each([
    'G=g P=p M=mer; ionice ${G}h ${P}r ${M}ge 1',
    'G=g P=p C=cre; ionice ${G}h ${P}r ${C}ate --title t --body b',
    'X=y; pnpm exec $X',
  ])('subagent deny, main session deny or ask: %s', (command) => {
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
    const main = run(command);
    expect(main.deny.length + main.ask.length).toBeGreaterThan(0);
  });

  test.each(['git diff $BASE', 'node scripts/x.mjs $ARG'])('subagent deny, main session ask: %s', (command) => {
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
    expect(run(command).ask.length).toBeGreaterThan(0);
  });

  // Programs from the list start no command themselves; an assignment (`TMPDIR=$TMPDIR`) is not an expanded argument.
  test.each([
    'rm -f $TMPDIR/x*',
    'ls $(git rev-parse --show-toplevel)',
    'cp $TMPDIR/a $TMPDIR/b',
    'echo $HOME',
    'cat $TMPDIR/x',
    'TMPDIR=$TMPDIR ./node_modules/.bin/vitest run test/x.test.ts',
  ])('allowed for subagent and main session: %s', (command) => {
    for (const role of [undefined, 'developer']) {
      const decision = run(command, role);
      expect(decision.deny).toEqual([]);
      expect(decision.ask).toEqual([]);
    }
  });
});

describe('positive regression', () => {
  test.each(['pnpm check:docs', 'pnpm test', 'git diff', 'git status', 'node scripts/kit/feiten.mjs'])(
    'reviewer still runs: %s',
    (command) => {
      expect(run(command, 'reviewer').deny).toEqual([]);
    },
  );

  test.each(['gh api repos/o/r/pulls/1'])('main session still can: %s', (command) => {
    expect(run(command).deny).toEqual([]);
  });
});

// Addition by the builder (task from the main session): after a wrapper every word must be literal, also after an
// unknown option.
describe('round-8b', () => {
  test.each(['sudo --weird v /usr/bin/g[h] pr merge 1', 'env --weird v /usr/bin/g* pr merge 1'])(
    'refused for main session and developer: %s',
    (command) => {
      expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
      expect(run(command).deny.length).toBeGreaterThan(0);
    },
  );
});

// Review findings B1 and I1: bypasses via env -S, git aliases and xargs.
describe('bypasses B1/I1', () => {
  const MERGE_ALL_ROLES = [
    "env -S'gh pr merge 1'",
    'env -Sgh pr merge 1',
    "env --split-string='gh pr merge 1'",
    "git -c 'alias.x=!gh pr merge 1' x",
    "git config alias.x '!gh pr merge 1'",
  ];

  test.each(MERGE_ALL_ROLES)('refused for main session and developer: %s', (command) => {
    expect(run(command).deny.length).toBeGreaterThan(0);
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
  });

  test.each([
    "env -S'gh pr close 1 --comment y'",
    "env -S'gh api -X POST repos/o/r/issues'",
    "git -c 'alias.x=!gh pr close 1' x",
    "git -c 'alias.x=!gh api -X POST repos/o/r/issues' x",
    "git config alias.x '!gh pr close 1'",
    "git config alias.x '!gh api -X POST repos/o/r/issues'",
    'git --config-env=alias.x=FOO x',
  ])('refused for subagent developer: %s', (command) => {
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
  });

  test.each(['xargs -a args.txt gh', 'cat f | xargs gh', 'xargs gh < f'])(
    'xargs with gh refused for main session and developer: %s',
    (command) => {
      expect(run(command).deny.length).toBeGreaterThan(0);
      expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
    },
  );

  test.each(['git -c core.quotepath=false log', 'env FOO=1 pnpm lint'])('main session still can: %s', (command) => {
    expect(run(command).deny).toEqual([]);
  });

  test('reviewer still can: gh api on a pull request', () => {
    expect(run('gh api "repos/{owner}/{repo}/pulls/1" --jq .state', 'reviewer').deny).toEqual([]);
  });
});

describe('bypasses round 2', () => {
  test.each([
    "env -u X -vS'gh pr close 1 --comment y'",
    "env -u X -S'gh api -X POST repos/o/r/issues'",
    "env -C . -S'\\_gh pr close 1'",
    "env --unset=X -S'gh pr close 1'",
    "env --chdir . -S'gh pr close 1'",
  ])('env option-with-value before -S refused for developer: %s', (command) => {
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
  });

  test('env -u X -vS review --approve refused for main session and developer', () => {
    const command = "env -u X -vS'gh pr review 1 --approve'";
    expect(run(command).deny.length).toBeGreaterThan(0);
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
  });

  test('env -u X -S gate label refused for main session', () => {
    expect(run("env -u X -S'gh pr edit 1 --add-label gate-wijziging'").deny.length).toBeGreaterThan(0);
  });

  test.each([
    'xargs -a args.txt env gh',
    'xargs -a args.txt command gh',
    'xargs -a args.txt nice gh',
    'xargs -a args.txt timeout 9 gh',
    'xargs -a args.txt /usr/bin/env gh',
    'xargs -a args.txt git',
    'cat f | xargs sh',
    String.raw`find . -exec env gh api repos/o/r/pulls/1 \;`,
  ])('xargs/find with wrapper or git refused for main session and developer: %s', (command) => {
    expect(run(command).deny.length).toBeGreaterThan(0);
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
  });

  test.each([
    'env -u X pnpm lint',
    'xargs -a files.txt prettier --check',
    "find . -name '*.ts' -exec grep -l foo {} +",
    'git config --get alias.st',
  ])('main session still can: %s', (command) => {
    expect(run(command).deny).toEqual([]);
  });
});

describe('bypasses round 3', () => {
  test.each([
    'env -i gh pr review 1 -ab ok',
    'env -i gh pr review 1 -aR o/r',
    'setsid gh pr review 1 -ab ok',
    'timeout 9 gh pr review 1 -aF body.txt',
    'env -i gh pr review 1 --comment -b ok',
  ])('gh pr review via wrapper refused for main session: %s', (command) => {
    expect(run(command).deny.length).toBeGreaterThan(0);
  });

  test('main session still can: gh api repos/o/r/pulls/1 --jq .reviews', () => {
    expect(run('gh api repos/o/r/pulls/1 --jq .reviews').deny).toEqual([]);
  });
});

describe('bypasses round 4: empty word before the gh group', () => {
  test.each([
    'gh "" api -X POST repos/o/r/statuses/abc -f state=success -f context=ci',
    'gh "" alias import a.yml',
    'gh "" m 1',
    'gh "" api graphql -F query=@q.graphql',
    "gh '' '' pr review 1 --comment -b x",
    'gh "" pr edit 1 --add-label gate-wijziging',
  ])('gh with an empty word refused for main session and developer: %s', (command) => {
    expect(run(command).deny.length).toBeGreaterThan(0);
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
  });

  test.each(['gh api repos/o/r/issues/1 --jq .state', 'gh "" api repos/o/r/pulls/1'])(
    'main session still can: %s',
    (command) => {
      expect(run(command).deny).toEqual([]);
    },
  );

  test.each(['gh issue view 1 --json state', 'gh "" issue view 1'])('only the replacement refuses: %s', (command) => {
    expect(onlyReplacedIssue(run(command).deny)).toBe(true);
  });
});

// rolhek-vooraf/AC-2 (ADR 0083 point 3, lessons #583 and #587): safety nets per segment, only on words the shell really
// expands. Every case let through below fails on the safety nets that test the whole command or quoted words.
describe('rolhek-vooraf/AC-2: vangnetten per segment', () => {
  const ROLES: (string | undefined)[] = [undefined, ...SUBAGENTS];
  const doorgelaten = (command: string, roles: readonly (string | undefined)[] = ROLES) => {
    for (const role of roles) {
      const decision = run(command, role);
      expect({ role, deny: decision.deny, ask: decision.ask }).toEqual({ role, deny: [], ask: [] });
    }
  };

  // (a) The gh subcommand is in another segment than the expanded argument (owner decision: for the main session; a
  // bare `$TMPDIR` counts as literal under the condition of (d)). Subagents keep
  // "gh alleen als één direct gh-leescommando".
  test('(a) main session: subcommand in another segment goes through: ls $HOME | gh api …', () => {
    doorgelaten('ls $HOME | gh api repos/o/r/actions/runs', [undefined]);
  });

  // Owner decision: after `cd $TMPDIR` the working directory is unknown (TMPDIR_MAP is dropped); an ask from AC-3 is
  // allowed, a deny is not.
  test.each([
    'cd $TMPDIR && gh api repos/o/r/issues --paginate',
    'cd $TMPDIR; gh api repos/o/r/pulls/1',
    'cd "$TMPDIR" && gh api repos/o/r/pulls/1',
  ])(
    'vervallen-documenten-weg/AC-5: (a) main session: no deny, and an ask only with the AC-3 message: %s',
    (command) => {
      const decision = run(command);
      expect(decision.deny).toEqual([]);
      // CHANGED (ADR 0100 point 4): one ask, not "any": without an ask the loop checked nothing.
      expect(decision.ask).toEqual([expect.stringContaining('AC-3')]);
    },
  );

  test.each([
    'cd $TMPDIR && gh api repos/o/r/issues --paginate',
    'cd $TMPDIR; gh api repos/o/r/pulls/1',
    'ls $HOME | gh api repos/o/r/actions/runs',
  ])('(a) subagent: no message about a variable word next to a gh subcommand: %s', (command) => {
    for (const role of SUBAGENTS) {
      expect(
        run(command, role).deny.filter((melding) => melding.includes('variable word next to a gh subcommand')),
      ).toEqual([]);
    }
  });

  test('(a) main session: TMPDIR assigned elsewhere is not literal, so not fully let through', () => {
    const decision = run('TMPDIR=x; cd $TMPDIR && gh api repos/o/r/issues');
    expect(decision.deny.length + decision.ask.length).toBeGreaterThan(0);
  });

  // (b) Quoted is no glob, brace expansion or POSIX class.
  test.each([
    `python3 -c "print(s.get('hooks', {}), {1: 2, 3: 4})"`,
    `gh api repos/o/r/pulls/1/files --jq '.[] | {path: .filename, n: .additions}'`,
    `echo '{a,b}'`,
    `echo "{a,b}"`,
    `echo '{1..3}'`,
    `node -e "console.log({a:1,b:2})"`,
    `echo '[[:alpha:]]'`,
  ])('(b) quoted word is literal: %s', (command) => {
    doorgelaten(command, [undefined, 'developer', 'tester']);
  });

  test.each([`echo '{a,b}'`])('(b) quoted word is literal for architect and docs: %s', (command) => {
    doorgelaten(command, ['architect', 'docs']);
  });

  // The spec examples themselves already pass on the current code (no comma for `{`, no class that yields gh); they
  // stay pinned. Reviewer drops out: it may only use `--jq` with values from [A-Za-z0-9_./,:-] (spec rolhek-lezen).
  test.each([`python3 -c "print(s.get('hooks', {}))"`, `gh api repos/o/r/pulls/1/files --jq '.[].filename'`])(
    '(b) spec example stays let through: %s',
    (command) => {
      doorgelaten(command, [undefined, 'developer', 'tester']);
    },
  );

  // `$` and backtick between double quotes keep counting.
  test.each([
    'G=gh; "$G" pr merge 1',
    '"$G" pr merge 1',
    'G=gh; "${G}" pr close 1 --comment b',
    'echo "`gh pr merge 1`"',
    'echo "$(gh pr merge 1)"',
  ])('(b) $ and backtick between double quotes stay refused for developer and main session: %s', (command) => {
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
    expect(run(command).deny.length).toBeGreaterThan(0);
  });

  // (c) No valid character class: no internal error, the word counts literally.
  test.each(['echo [z-a]', 'echo a[z-a]b', 'echo g[', 'echo [h', 'echo /usr/bin/g[z-a]h', 'ls x[', 'ls g[z-a]'])(
    '(c) invalid class is literal, no internal error: %s',
    (command) => {
      for (const role of ROLES) expect(() => run(command, role)).not.toThrow();
      doorgelaten(command);
    },
  );

  // (d) `$TMPDIR/` at the start of a word is literal, as long as TMPDIR is nowhere else in the command.
  test.each(['ls $TMPDIR/x', 'cat "$TMPDIR/x"', 'cat "$TMPDIR"/x', 'cat $TMPDIR/x pr', 'cat "$TMPDIR/x" run'])(
    '(d) $TMPDIR/ is literal: %s',
    (command) => {
      doorgelaten(command);
    },
  );

  test.each(['TMPDIR=x; cat "$TMPDIR/a" pr', 'export TMPDIR=x && cat $TMPDIR/a run'])(
    '(d) TMPDIR assigned elsewhere: not literal, variable word next to subcommand refused for every role: %s',
    (command) => {
      expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
      expect(run(command).deny.length).toBeGreaterThan(0);
    },
  );

  // (e) A for loop of which every segment starts an EXPANSION_SAFE program or git with a GIT_LEZEN subcommand.
  test.each([
    'for d in .claude/worktrees/*/; do echo "== $d"; git -C "$d" status -sb; done',
    'for f in docs/*.md; do cat "$f"; done',
    'for d in .claude/worktrees/*/; do git -C "$d" log -1; done',
  ])('(e) for loop with only safe segments: %s', (command) => {
    doorgelaten(command);
  });

  test('(e) for loop with a writing git subcommand stays refused for a subagent', () => {
    const command = 'for d in .claude/worktrees/*/; do git -C "$d" reset --hard; done';
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
  });

  // Regression: what keeps being refused.
  test.each([
    'G=gh; $G pr merge 1',
    'x=g; ${x}h pr merge 1',
    '$(echo gh) pr merge 1',
    'g[h] pr merge 1',
    '{g,x}h pr merge 1',
    '[[:alpha:]]h pr merge 1',
  ])('regression: non-literal gh stays refused for every role: %s', (command) => {
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
    expect(run(command).deny.length).toBeGreaterThan(0);
  });
  test.each(["env -S'gh pr merge 1'", 'env -Sgh pr merge 1', "env --split-string='gh pr merge 1'"])(
    'regression: env -S stays refused for every role: %s',
    (command) => {
      expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
      expect(run(command).deny.length).toBeGreaterThan(0);
    },
  );
  test.each(['echo {a,b}', 'echo {1..3}', 'echo $HOME run', 'echo $HOME pr; echo x'])(
    'regression: unquoted brace expansion and variable word next to subcommand in the same segment stay refused: %s',
    (command) => {
      expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
      expect(run(command).deny.length).toBeGreaterThan(0);
    },
  );

  // After `cd $TMPDIR` (a fixed directory outside the repo; ctx.root is /repo) writing to protected paths stays closed.
  test.each([
    'cd $TMPDIR && cp x /repo/.claude/settings.json',
    'cd $TMPDIR && cd .. && cp x repo/.claude/settings.json',
    'cd $TMPDIR/.. && cp x .claude/settings.json',
    'cd $TMPDIR && rm -rf ..',
    'cd $TMPDIR && cd /repo && cp x .claude/settings.json',
  ])('regression: after cd $TMPDIR stays closed (main session ask or deny, subagent deny): %s', (command) => {
    const main = run(command);
    expect(main.deny.length + main.ask.length).toBeGreaterThan(0);
    for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
  });

  test('regression: after cd $TMPDIR writing in .git stays closed for every role', () => {
    const command = 'cd $TMPDIR && echo x > /repo/.git/config';
    expect(run(command).deny.length).toBeGreaterThan(0);
    for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
  });

  test('regression: (c) a class that still yields gh stays refused', () => {
    const command = 'foo /usr/bin/g[z-ah] pr list';
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
    expect(run(command).deny.length).toBeGreaterThan(0);
  });

  // Review B1: ANSI-C quoting `$'…'` knows `\'`; a single quote in it does not close the word. What stands unquoted
  // after it stays brace expansion or glob, also without a literal `gh`. Subagent: deny.
  test.each([
    String.raw`echo $'\'' {g,x}h`,
    String.raw`echo $'a\'b' {g,x}h`,
    String.raw`echo $'\'' /usr/bin/g[h]`,
    String.raw`echo $'\'' g*`,
    String.raw`echo $'\'' g?`,
    String.raw`echo $'\'' [[:alpha:]]h`,
    String.raw`echo $'\'' g{h..h}`,
    String.raw`echo $'x' $'\'' /usr/bin/g[h]`,
    String.raw`echo $(echo "it's") {g,x}h`,
    String.raw`echo "$(echo '"')" {g,x}h`,
    String.raw`echo $(echo $'\'') /usr/bin/g[h]`,
    String.raw`echo "$(echo "a'b")" g*`,
  ])('review B1: ANSI-C or nested quotes hide no brace or glob for a subagent: %s', (command) => {
    for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
  });

  // Review B2: an assignment of TMPDIR via a builtin with a quoted or escaped name does not make `cd $TMPDIR` known.
  test.each([
    String.raw`printf -v 'TMPDIR' %s x; cd $TMPDIR && gh api repos/o/r/issues`,
    String.raw`printf -v "TMPDIR" %s x; cd $TMPDIR && gh api repos/o/r/issues`,
    String.raw`printf -v TMP\DIR %s x; cd $TMPDIR && gh api repos/o/r/issues`,
    String.raw`read "TMPDIR" <<< x; cd $TMPDIR && gh api repos/o/r/issues`,
    String.raw`read 'TMPDIR' <<< x; cd $TMPDIR && gh api repos/o/r/issues`,
    String.raw`declare T\MPDIR=x; cd $TMPDIR && gh api repos/o/r/issues`,
    String.raw`declare 'TMPDIR=x'; cd $TMPDIR && gh api repos/o/r/issues`,
    String.raw`export "TMPDIR=x"; cd $TMPDIR && gh api repos/o/r/issues`,
    String.raw`typeset T"MP"DIR=x; cd $TMPDIR && gh api repos/o/r/issues`,
    String.raw`local TMP''DIR=x; cd $TMPDIR && gh api repos/o/r/issues`,
  ])('review B2: indirect TMPDIR assignment, main session ask or deny: %s', (command) => {
    const decision = run(command);
    expect(decision.deny.length + decision.ask.length).toBeGreaterThan(0);
  });

  // Review B3 (owner decision): a loop goes through only with truly reading git, not with the full GIT_LEZEN.
  test.each(['commit -m x', 'add .', 'fetch', 'push', 'config x y', 'branch x', 'remote add x y'])(
    'review B3: loop with git %s does not fully go through for the main session',
    (sub) => {
      const decision = run(`for d in a b; do git -C "$d" ${sub}; done`);
      expect(decision.deny.length + decision.ask.length).toBeGreaterThan(0);
    },
  );

  test.each(['status -sb', 'log -1', 'diff', 'show'])(
    'review B3: loop with git %s stays let through for the main session',
    (sub) => {
      doorgelaten(`for d in a b; do git -C "$d" ${sub}; done`, [undefined]);
    },
  );

  test.each([
    'for d in a/*/; do git -c x=y -C "$d" status; done',
    'for d in a/*/; do git --git-dir=x -C "$d" log; done',
    'for d in a/*/; do env echo "$d"; done',
    'for d in a/*/; do /tmp/echo "$d"; done',
  ])('regression: (e) loop with an unsafe segment refused for a subagent: %s', (command) => {
    for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
  });

  test.each([
    String.raw`unset TMPDIR; cd $TMPDIR && gh api repos/o/r/issues`,
    'n=TMP; declare ${n}DIR=x; cd $TMPDIR && gh api repos/o/r/issues',
    'for d in a b; do git -C "$d" reflog; done',
    'for d in a b; do git -C "$d" format-patch -1; done',
    'for d in a b; do git -C "$d" ls-remote; done',
  ])('review: main session ask or deny: %s', (command) => {
    const decision = run(command);
    expect(decision.deny.length + decision.ask.length).toBeGreaterThan(0);
  });

  test('review: an invalid class after an escape gives no throw', () => {
    const command = String.raw`echo '\ [[:alpha:]]h'`;
    for (const role of ROLES) expect(() => run(command, role)).not.toThrow();
  });

  test('accepted false positive (R-ROLE-11): a split word such as "x g"* is refused', () => {
    const command = 'echo "x g"*';
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
    expect(run(command).deny.length).toBeGreaterThan(0);
  });

  // Review round 2, R2-B1: an unquoted backtick with a `'` in it, or a `$(…)` with a `)` between quotes, throws the
  // reader out of step; what stands unquoted after it stays brace or glob. Subagent: deny.
  test.each([
    "echo `echo '` {g,x}h '`",
    "echo `echo '` /usr/bin/g[h] '`",
    "echo `echo '` g* '`",
    "echo `printf '%s' a` x' {g,x}h '",
    String.raw`echo $(echo ')') {g,x}h`,
    String.raw`echo $(echo ')' ) g*`,
    String.raw`echo $(printf '%s' ')') /usr/bin/g[h]`,
    String.raw`echo $(echo "(" ) g*`,
    String.raw`echo $(echo ')') '{x}' {g,x}h '`,
  ])('review R2-B1: backtick or $( ) with quotes hides no brace or glob for a subagent: %s', (command) => {
    for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
  });

  // Decided behaviour: when the command holds `$'`, a backtick or `$(` anywhere, no word counts as quoted for the glob
  // and brace checks.
  test.each([String.raw`echo $(date) '{a,b}'`, String.raw`echo "$(date)" '{a,b}'`])(
    'accepted false positive (R-ROLE-11): quoted brace next to a substitution is refused for a subagent: %s',
    (command) => {
      for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
    },
  );

  test("without substitution echo '{a,b}' stays let through for a subagent", () => {
    doorgelaten("echo '{a,b}'", ['developer', 'tester']);
  });

  test.each(['source x; cd $TMPDIR && gh api repos/o/r/issues', '. x; cd $TMPDIR && gh api repos/o/r/issues'])(
    'review: source or dot makes the TMPDIR exception invalid (main session ask or deny): %s',
    (command) => {
      const decision = run(command);
      expect(decision.deny.length + decision.ask.length).toBeGreaterThan(0);
    },
  );

  test('review: builtin declare with an escaped TMPDIR name does not make cd $TMPDIR known (main session ask or deny)', () => {
    const decision = run(String.raw`builtin declare T\MPDIR=x; cd $TMPDIR && gh api repos/o/r/issues`);
    expect(decision.deny.length + decision.ask.length).toBeGreaterThan(0);
  });

  // Owner decision (b), 6 November 2026: quotes count only when the whole command holds no uncertain construct
  // (`#`, `${`, `$'`, `$(`, backtick, `\`, newline). Otherwise every word counts as unquoted for the glob and brace
  // checks.
  test.each([
    "echo a; # it's\necho {g,x}h\necho x'",
    "true && # it's\necho /usr/bin/g[h]\necho x'",
    "echo a | # it's\ncat g*\necho x'",
    "echo a ; # it's\necho {g,x}h '\necho '",
    'echo "${x#\'x"y\'}" {g,x}h \'',
    'echo "${x#\'x"y\'}" /usr/bin/g[h]',
    'echo /usr/bin/g\\\n* pr',
    'echo /usr/bin/g\\\n[h]',
    'echo {g,\\\nx}h',
  ])('review round 3: uncertain construct makes quotes invalid, subagent deny: %s', (command) => {
    for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
  });

  test.each([
    "echo '{a,b}'",
    `python3 -c "print(s.get('hooks', {}))"`,
    `gh api repos/o/r/pulls/1/files --jq '.[] | {path: .filename, n: .additions}'`,
  ])('(b) stays let through for main session, developer and tester: %s', (command) => {
    doorgelaten(command, [undefined, 'developer', 'tester']);
  });

  test.each(["echo '{a,b}' # x", 'echo "${HOME}" \'{a,b}\''])(
    'accepted false positive (R-ROLE-11): quoted brace next to an uncertain construct is refused for a subagent: %s',
    (command) => {
      for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
    },
  );

  // Backslash-newline is a line continuation, as in bash.
  test('line continuation: ca\\<nl>t x reads as cat and goes through for developer and main session', () => {
    doorgelaten('ca\\\nt x', [undefined, 'developer']);
  });

  test('line continuation: g\\<nl>h pr merge 1 reads as gh pr merge and is refused for every role', () => {
    const command = 'g\\\nh pr merge 1';
    expect(run(command).deny.length).toBeGreaterThan(0);
    for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
  });

  test('line continuation: git pu\\<nl>sh is refused for a subagent', () => {
    for (const role of SUBAGENTS) expect(run('git pu\\\nsh', role).deny.length).toBeGreaterThan(0);
  });

  // R4-1: `((` (arithmetic command, without `$`) counts as an uncertain construct.
  test.each([
    "(( x = 1 )); echo ' ; echo {g,x}h '",
    "(( x = 1 )) && echo it's && echo /usr/bin/g[h] '",
    "(( x = ')' )); echo {g,x}h '",
    '(( x = 1 )); echo "\'" g* \'',
  ])('review R4-1: (( command with a quote makes quotes invalid, subagent deny: %s', (command) => {
    for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
  });

  test("accepted false positive (R-ROLE-11): (( 1 )); echo '{a,b}' is refused for a subagent", () => {
    for (const role of SUBAGENTS) expect(run("(( 1 )); echo '{a,b}'", role).deny.length).toBeGreaterThan(0);
  });

  // R4-2: a continuation as a separate word before gh makes the first word empty and does not change the outcome.
  test('review R4-2: a separate line continuation before gh gives the same outcome for the main session', () => {
    const zonder = run('gh api repos/o/r/labels -f name=x');
    const met = run('\\\n gh api repos/o/r/labels -f name=x');
    expect(met.deny).toEqual(zonder.deny);
    expect(met.ask).toEqual(zonder.ask);
  });

  // review round 6 P1-1: a loop variable can become a git or program option (`--output=docs/framework.md`, `-rf`, a
  // glob).
  test('review round 6 P1-1: loop with an option value as git argument: subagent deny, main session ask or deny', () => {
    const command = 'for d in --output=docs/framework.md; do git diff "$d"; done';
    for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
    const main = run(command);
    expect(main.deny.length + main.ask.length).toBeGreaterThan(0);
  });

  test.each([
    'for f in -rf; do rm "$f" x; done',
    'for d in *; do git diff "$d"; done',
    'for d in $X; do git log "$d"; done',
  ])(
    'review round 6 P1-1: loop with an uncertain value does not fully go through (main session ask or deny): %s',
    (command) => {
      const main = run(command);
      expect(main.deny.length + main.ask.length).toBeGreaterThan(0);
    },
  );

  test.each([
    'for d in .claude/worktrees/*/; do git -C "$d" status -sb; done',
    'for f in docs/*.md; do cat "$f"; done',
  ])('review round 6 P1-1: loop with a safe prefix stays let through: %s', (command) => {
    doorgelaten(command, [undefined, 'developer']);
  });

  // Strict allowlist for safe loops: loop name [a-z_][a-z0-9_]*, head values ^[A-Za-z0-9_./][A-Za-z0-9_./*-]*$, loop
  // variable in the body only between double quotes and starting with $d or a literal character that is not `-`, no
  // assignment in the body.
  test.each([
    // B1: a prefix turns a harmless value into an option
    'for d in output=x; do git diff --$d; done',
    'for d in output=x; do git grep -$d; done',
    'for d in output; do git diff --"$d"; done',
    'for d in output; do git diff "-$d"; done',
    // B2: word splitting and a quoted value with a space
    "for d in 'a --output=x'; do git diff $d; done",
    'for d in "a --output=x"; do git diff $d; done',
    'for d in a; do git diff $d; done',
    // B3: the loop variable is reassigned in the body
    'for d in a b; do printf -v d --output=x; git diff "$d"; done',
    'for d in a b; do read d <<< --output=x; git diff "$d"; done',
    'for d in a b; do d=--output=x; git diff "$d"; done',
    'for d in a b; do declare d=--output=x; git diff "$d"; done',
    // loop name in capitals
    'for PATH in a b; do git -C "$PATH" log -1; done',
    'for D in a b; do git diff "$D"; done',
    // a class that does not match gh tells the new rule apart from globForGh
    'for d in [-]x; do git diff "$d"; done',
    'for d in ?x; do git diff "$d"; done',
    'for d in *x; do git diff "$d"; done',
  ])('review round 6: strict loop allowlist, subagent deny, main session ask or deny: %s', (command) => {
    for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
    const main = run(command);
    expect(main.deny.length + main.ask.length).toBeGreaterThan(0);
  });

  // R6-1: a quoted dash before the loop variable turns the value into an option once the quotes are removed.
  test.each([
    'for d in output; do git diff "-""$d"; done',
    'for d in output; do git diff "--""$d"; done',
    'for d in output; do git grep "-""$d"; done',
    'for d in output; do git grep "--""$d"; done',
    'for d in output; do git diff "-"\'\'"$d"; done',
    'for d in output; do git diff "--"\'\'"$d"; done',
    'for d in output; do git diff \'\'"-""$d"; done',
    'for d in Output; do git diff "-""${d}"; done',
  ])(
    'review round 7: quoted dash before the loop variable is unsafe, subagent deny, main session ask or deny: %s',
    (command) => {
      for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
      const main = run(command);
      expect(main.deny.length + main.ask.length).toBeGreaterThan(0);
    },
  );

  test.each([
    'for d in .claude/worktrees/*/; do echo "== $d"; git -C "$d" status -sb; done',
    'for f in docs/*.md; do cat "$f"; done',
    'for d in a b; do git -C "$d" log -1; done',
    'for d in a b; do git -C "$d" diff "$d"/x; done',
  ])('review round 6: safe loop stays let through for main session and developer: %s', (command) => {
    doorgelaten(command, [undefined, 'developer']);
  });

  test('a brace in the loop head is unsafe: main session ask or deny, subagent deny', () => {
    const command = 'for f in {-rf,x}; do rm "$f" y; done';
    const main = run(command);
    expect(main.deny.length + main.ask.length).toBeGreaterThan(0);
    for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
  });

  // review round 6 P1-2: the checkout can be under TMPDIR; after `cd $TMPDIR` the working directory is unknown.
  test.each([
    'cd "$TMPDIR/repo/.claude" && cp /tmp/payload settings.json',
    'cd "$TMPDIR/repo/.git" && cp /tmp/payload config',
  ])('review round 6 P1-2: checkout under TMPDIR, writing after cd goes fully through for no role: %s', (command) => {
    const tmpCtx = { ...ctx, root: '/tmp/repo', cwd: '/tmp/repo' };
    for (const role of [undefined, ...SUBAGENTS]) {
      const decision = decide(
        { tool_name: 'Bash', tool_input: { command }, ...(role === undefined ? {} : { agent_type: role }) },
        tmpCtx,
      );
      expect({ role, dicht: decision.deny.length + decision.ask.length > 0 }).toEqual({ role, dicht: true });
    }
  });
});

// Lessons #583 and #587, rolhek-vooraf/AC-2 (c): a `]` directly after `[` is a class character; no internal error.
describe('rolhek-vooraf/AC-2 (c): ] as the first character of a class gives no internal error', () => {
  test.each(["echo '[]x(]'", `gh api repos/o/r/issues --jq '.[] | "\\(.number)\\t\\(.created_at[:10])"'`])(
    'let through for the main session, no throw: %s',
    (command) => {
      expect(() => run(command)).not.toThrow();
      const decision = run(command);
      expect({ deny: decision.deny, ask: decision.ask }).toEqual({ deny: [], ask: [] });
    },
  );
});

// Lesson #622, rolhek-vooraf/AC-2 (c): without a closing `]` the `[` is literal (bash); `[!]` or `[^]` without a later
// `]` is therefore no class and cannot point to gh. A real class that matches gh stays closed.
describe('rolhek-vooraf/AC-2 (c): [ without a closing ] is literal', () => {
  test.each(['ls g[!]', 'ls g[^]', 'ls g[!', 'ls [!]h', 'ls [^]h'])(
    'no gh glob refusal for main session and developer: %s',
    (command) => {
      for (const role of [undefined, 'developer']) {
        const decision = run(command, role);
        expect({ role, deny: decision.deny, ask: decision.ask }).toEqual({ role, deny: [], ask: [] });
      }
    },
  );

  test.each(['ls g[h]', 'ls g[!x]', 'ls [[:alpha:]]h', 'ls g[[:alpha:]]', 'ls g[]h]'])(
    'a class that can match gh stays closed: %s',
    (command) => {
      for (const role of [undefined, 'developer']) {
        const decision = run(command, role);
        expect({ role, dicht: decision.deny.length + decision.ask.length > 0 }).toEqual({ role, dicht: true });
      }
    },
  );
});

// Lesson #618/#622, rolhek-vooraf/AC-2 (c): a negation is case-sensitive (bash): `[!G]` lets `g` through, so
// `/usr/bin/[!G]h` can be `gh` and stays closed for every role.
describe('rolhek-vooraf/AC-2 (c): a negation with a capital letter can point to gh', () => {
  test.each(['/usr/bin/[!G]h pr merge 1', '/usr/bin/[!G]h pr list', '/usr/bin/[!H]h pr list'])(
    'closed for every role: %s',
    (command) => {
      for (const role of [undefined, ...SUBAGENTS]) {
        const decision = run(command, role);
        expect({ role, dicht: decision.deny.length + decision.ask.length > 0 }).toEqual({ role, dicht: true });
      }
    },
  );

  test('the refusal names the word with the class', () => {
    const decision = run('/usr/bin/[!G]h pr list');
    expect([...decision.deny, ...decision.ask].join('\n')).toContain('[!G]h');
  });
});

// Lesson #622 (B3): an escape in a class (`[\!g]`) can make bash expand to `gh`; the tokenizer does not see it. Fail
// closed.
describe('rolhek-vooraf/AC-2 (c) (B3): an escape in a glob class can point to gh', () => {
  test.each(['ionice /usr/bin/[\\!g]h issue create', 'setsid /usr/bin/g[\\!x] pr merge 1'])(
    'closed for every role: %s',
    (command) => {
      for (const role of [undefined, ...SUBAGENTS]) {
        const decision = run(command, role);
        expect({ role, dicht: decision.deny.length + decision.ask.length > 0 }).toEqual({ role, dicht: true });
      }
    },
  );
});

// Lesson #619, rolhek-vooraf/AC-4 (ADR 0086): the body of a heredoc with a quoted delimiter is literal for the
// substitution finder; everything bash does run stays closed. The bash version is in the test name (#626).
const BASH_VERSIE = spawnSync('bash', ['--version'], { encoding: 'utf8' }).stdout.split('\n')[0] ?? 'bash unknown';
const NIET_LETTERLIJK = 'a command word that is not literal';

function geweigerd(command: string, role?: string): boolean {
  return run(command, role).deny.some((melding) => melding.includes(NIET_LETTERLIJK));
}

describe('rolhek-vooraf/AC-4: a quoted heredoc is no substitution', () => {
  const DOORGELATEN = [
    "cat > /tmp/x.txt <<'EOF'\nso `g*.md` did not match\nEOF",
    "cat > /tmp/x.txt <<'EOF'\nso `lefthook.ym[]l]` x\nEOF",
    'cat > /tmp/x.txt <<"EOF"\nso `g*.md` x\nEOF',
    'cat > /tmp/x.txt <<\\EOF\nso `g*.md` x\nEOF',
    "cat > /tmp/x.txt <<-'EOF'\n\tso `g*.md` x\n\tEOF",
    "cat > /tmp/x.txt <<'EOF'\n$(rm -rf x) `g*.md`\nEOF",
    "git commit -F - <<'EOF'\nfix `g*.md` and `x[y]`\n\nMore text\nEOF",
    "cat <<'A' <<'B'\n`g*.md`\nA\n`h*.md`\nB",
    "cat <<'A B'\n`g*.md`\nA B",
    'cat <<E"O"F\n`g*.md`\nEOF',
  ];

  test.each(DOORGELATEN)('let through for main session and subagent: %j', (command) => {
    for (const role of [undefined, ...SUBAGENTS])
      expect({ role, geweigerd: geweigerd(command, role) }).toEqual({ role, geweigerd: false });
  });

  const BLIJFT_DICHT = [
    ['unquoted delimiter', 'cat > /tmp/x.txt <<EOF\nso `g*.md` x\nEOF'],
    ['delimiter with a variable', 'cat <<$x\n`g*.md`\nx'],
    ['body without a closing line', "cat <<'EOF'\n`g*.md`\nEOFX"],
    ['closing line with a trailing space', "cat <<'EOF'\n`g*.md`\nEOF \n"],
    ['closing line with CRLF', "cat <<'EOF'\n`g*.md`\nEOF\r\n"],
    ['here-string', "cat <<<'EOF'\n`g*.md`\nEOF"],
    ['rest of the operator line', "cat <<'E'; `g*.md`\nx\nE"],
    ['command after the closing line', "cat <<'E'\nx\nE\n`g*.md`"],
    ['operator between quotes', 'echo "<<\'EOF\'"\n`g*.md`\nEOF'],
    ['operator in a comment', "# <<'EOF'\n`g*.md`\nEOF"],
    ['shift in arithmetic parentheses', '(( 1 << "2" ))\n`g*.md`\n2'],
    ['pattern in double brackets', '[[ a == "<<\'E\'" ]]\n`g*.md`\nE'],
    ['ANSI-C delimiter: the reader does not decode it', "cat <<$'EOF'\n`g*.md`\nEOF"],
    ['line continuation in the delimiter is no quoting', 'cat <<EO\\\nF\n`g*.md`\nEOF'],
    ['shift in $[…]', 'echo $[1 << "2" ]\n`g*.md`\n2'],
    ['heredoc inside $(…) keeps being checked', 'echo $(cat <<E\n`g*.md`\nE\n)'],
  ] as const;

  test.each(BLIJFT_DICHT)('stays closed for main session and subagent: %s', (_naam, command) => {
    for (const role of [undefined, ...SUBAGENTS])
      expect({ role, geweigerd: geweigerd(command, role) }).toEqual({ role, geweigerd: true });
  });

  test('the raw safety nets still see the body: gh pr merge in a quoted heredoc stays refused', () => {
    const command = "cat <<'EOF'\ngh pr merge 1\nEOF";
    for (const role of [undefined, ...SUBAGENTS]) {
      const decision = run(command, role);
      expect({ role, dicht: decision.deny.length > 0 }).toEqual({ role, dicht: true });
    }
  });

  test(`differential (${BASH_VERSIE}): bash runs nothing in a quoted heredoc, but does in an unquoted one and with a shift`, (ctx) => {
    ctx.skip(vermogen('kooi').ontbreekt, vermogen('kooi').melding);
    const map = mkdtempSync(path.join(tmpdir(), 'heredoc-'));
    try {
      const draai = (naam: string, script: string): boolean => {
        const marker = path.join(map, naam);
        inKooi(script.replaceAll('MARKER', marker), { werkmap: map });
        return existsSync(marker);
      };
      expect(draai('quoted', "cat > /dev/null <<'EOF'\n`touch MARKER`\n$(touch MARKER)\nEOF")).toBe(false);
      expect(draai('unquoted', 'cat > /dev/null <<EOF\n`touch MARKER`\nEOF')).toBe(true);
      expect(draai('shift', '(( 1 << "2" ))\n`touch MARKER`\n2')).toBe(true);
    } finally {
      rmSync(map, { recursive: true, force: true });
    }
  });
});

// codeql-bewaking/AC-1, AC-2, AC-3: subagentTokens tests a broad "github" substring plus a token form (no host
// parsing). codeql-bewaking/AC-4 and AC-5 have no behaviour test of their own: AC-4 (gitDir without statSync) is
// covered by the existing tests in test/hooks/meting.test.ts ("zonder METING_DIR, gewone repo", "branch uit .git/HEAD",
// "zonder METING_DIR, worktree met gitdir en commondir"); review and CodeQL check that there is no statSync any more
// and the CodeQL result (AC-5).
describe('codeql-bewaking: broad github match in subagentTokens', () => {
  const MELDING =
    'subagent: the GitHub API with a token via curl/wget bypasses the gh allowlist; use a reading gh command';

  test.each([
    'curl -H "Authorization: token x" https://raw.githubusercontent.com/o/r/main/f',
    'curl -u user:x https://github.example.org/api/v3/user',
    'curl -su user:x https://uploads.github.com/x',
    'curl -uuser:x https://github.com/x',
    'wget --http-user=u --http-password=x https://github.example.org/x',
  ])('codeql-bewaking/AC-1: subagent refused with the existing message: %s', (command) => {
    for (const role of SUBAGENTS) {
      const decision = run(command, role);
      expect(decision.deny.join(' | '), role).toContain(MELDING);
    }
  });

  // Regression: the old token regex was case-insensitive, so `-U` also counted as a credential flag.
  test('codeql-bewaking/AC-1: curl -U (capital) with github stays refused with the existing message', () => {
    for (const role of SUBAGENTS) {
      const decision = run('curl -U user:x https://github.com/x', role);
      expect(decision.deny.join(' | '), role).toContain(MELDING);
    }
  });

  test('codeql-bewaking/AC-2: curl -u without github in the arguments gets no deny for a subagent', () => {
    for (const role of SUBAGENTS)
      expect({ role, deny: run('curl -u user:x https://example.com/x', role).deny }).toEqual({ role, deny: [] });
  });

  // Accepted false positive (R-ROLE-11): "github" in the URL and a token word (`tokens.ts`) together count as a token
  // via curl/wget, also without credentials; the subagent then uses a reading gh command.
  test('codeql-bewaking/AC-3: accepted false positive: a read of raw.githubusercontent.com with "tokens" in the path is refused', () => {
    const command = 'curl https://raw.githubusercontent.com/o/r/main/src/tokens.ts';
    for (const role of SUBAGENTS) {
      const decision = run(command, role);
      expect(decision.deny.join(' | '), role).toContain(MELDING);
    }
  });
});

// gh-endpoint-form/AC-15 (OV-1): GitHub reads `%2F` as `/`, so a fixed word as its own segment of a branch name is read.
describe('gh-endpoint-form/AC-15: a fixed word in a branch name, written with %2F', () => {
  const MERGES = 'only the owner merges (also auto-merge), for every role (WS-04)';
  const SELF = 'gh api: only the owner sets labels, reviews and statuses';
  test.each([
    ['gh api repos/o/r/branches/feat', 'merge', MERGES],
    ['gh api repos/o/r/contents/x', 'merge', MERGES],
    ['gh api -X DELETE repos/o/r/git/refs/heads/feat', 'labels', SELF],
    ['gh api -X DELETE repos/o/r/git/refs/heads/feat', 'reviews', SELF],
    ['gh api -X DELETE repos/o/r/git/refs/heads/feat', 'statuses', SELF],
  ])('gh-endpoint-form/AC-15: an escaped slash gets the reason of a plain one (%s, %s)', (start, word, reason) => {
    for (const role of [undefined, 'developer']) {
      expect(run(`${start}/${word}`, role).deny).toContain(reason);
      expect(run(`${start}%2F${word}`, role).deny).toContain(reason);
    }
  });
});

// gh-endpoint-form/AC-22: accepted false positives (R-ROLE-11). The gate does not read the file of `--input`, and it
// cannot tell an issue from a pull request by its number.
describe('gh-endpoint-form/AC-22: the label rule on one issue or pull request refuses more than labels', () => {
  const LABEL =
    'gh api: a write to one issue or pull request with a labels field, --input, a query or a field name that is not a plain word can set labels, and only the owner does that (R-ROLE-08); give each field with -f or -F';
  test.each([
    'gh api -X PATCH repos/o/r/issues/7 --input state-only.json',
    "gh api -X PATCH repos/o/r/issues/7 -f 'labels[]=bug'",
  ])('gh-endpoint-form/AC-22: accepted false positive: %s gets the label reason', (command) => {
    expect(run('gh api -X PATCH repos/o/r/issues/7 -f state=closed').deny).toStrictEqual([]);
    for (const role of [undefined, 'developer', 'reviewer']) expect(run(command, role).deny).toContain(LABEL);
  });
});

// gh-endpoint-form/AC-35: accepted false positive (R-ROLE-11). The gate reads the command words, not what `--help` does.
describe('gh-endpoint-form/AC-35: the help of gh repo delete', () => {
  const REPO_DELETE =
    'deleting a repository cannot be undone, so no role does it; the owner does it in the settings on GitHub (R-ROLE-08)';
  test('gh-endpoint-form/AC-35: accepted false positive: gh repo delete --help is refused', () => {
    expect(run('gh help repo delete').deny).toStrictEqual([]);
    for (const role of [undefined, 'developer', 'reviewer'])
      expect(run('gh repo delete --help', role).deny, role ?? 'main session').toContain(REPO_DELETE);
  });
});
