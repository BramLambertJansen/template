import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { inKooi } from '../../scripts/kit/kooi.mjs';
import { vermogen } from '../setup/vermogen.ts';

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

const SUBAGENTS = ['developer', 'tester', 'architect', 'docs'];

const SUBAGENT_DENIED = [
  'gh pr new --title x --body y',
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

const SUBAGENT_ALLOWED = [
  'gh pr view 1',
  'gh pr diff 1',
  'gh pr checks 1',
  'gh pr list',
  'gh pr status',
  'gh run view 1',
  'gh run list',
  'gh run watch 1',
  'gh issue view 1',
  'gh issue list',
  'gh repo view',
  'gh api repos/o/r/pulls/1',
];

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

describe('gh-allowlist voor subagents', () => {
  describe.each(SUBAGENTS)('%s', (role) => {
    test.each(SUBAGENT_DENIED)('geweigerd: %s', (command) => {
      expect(run(command, role).deny.length).toBeGreaterThan(0);
    });
    test.each(SUBAGENT_ALLOWED)('toegestaan: %s', (command) => {
      expect(run(command, role).deny).toEqual([]);
    });
  });
});

describe('gh-omzeilingen die voor elke rol dicht zijn', () => {
  test.each(ALL_ROLES_DENIED)('subagent: %s', (command) => {
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
  });
  test.each(ALL_ROLES_DENIED)('hoofdsessie: %s', (command) => {
    expect(run(command).deny.length).toBeGreaterThan(0);
  });
});

describe('pnpm format via opties en brede formatters', () => {
  test.each([
    'pnpm -s format',
    'pnpm --dir . format',
    'pnpm -C . format',
    'pnpm exec prettier --write .',
    'npx prettier -w .',
    'pnpm exec eslint --fix .',
  ])('subagent geweigerd: %s', (command) => {
    for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
  });

  test('gerichte formattering met expliciete paden blijft toegestaan', () => {
    expect(run('pnpm exec prettier --write src/a.ts', 'developer').deny).toEqual([]);
  });

  test('de hoofdsessie houdt een ask op pnpm -s format', () => {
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
    'env -u X gh pr create',
    'env GH_TOKEN=x gh pr create',
    'nice -n 5 gh pr create',
    'command gh pr create',
    '/usr/bin/gh pr create',
    'echo 1 | xargs gh pr merge',
    "bash -c 'gh pr create'",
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

  test.each(ALL)('alle rollen: %s', (command) => {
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
    'gh pr view 1 --json state --jq \'.state | test("\\w")\'',
    'gh pr view 1 --json state,mergedAt',
    'gh run view 1 --log-failed',
  ])('hoofdsessie blijft toegestaan: %s', (command) => {
    expect(run(command).deny).toEqual([]);
  });
});

describe('ruwe-tekstregel', () => {
  // Owner decision 2026-10-26: a coarse, closed rule on the raw command text, no shell parsing.
  const SUB_RAW_DENIED = [
    'gh api {repos/o/r/pulls,-XPOST,-fhead=x,-fbase=main,-ftitle=t}',
    'echo $(gh pr create --title x --body y)',
    'echo `gh pr create --title x`',
    "eval 'gh pr create --title x --body y'",
    "echo 'gh pr create' | bash",
    "bash <<'E'\ngh pr create --title x\nE",
    'source ./x.sh',
    '. ./x.sh',
    'sh < x.sh',
  ];
  const SUB_RAW_ALLOWED = [
    'gh pr view 1',
    'gh pr view 1 --json state --jq .state',
    'gh run view 1 --log-failed',
    'gh api repos/o/r/pulls/1',
    'ls',
    'pnpm exec vitest run test/x.test.ts',
    'echo hallo | grep h',
    'echo {a}',
    // Shell tricks count only when the text contains gh, github or credential.
    'echo $(date)',
    'echo `date`',
    'ls $(git rev-parse --show-toplevel)',
    "cat <<'E'\nhallo\nE",
  ];
  const ALL_RAW_DENIED = [
    '{ gh pr merge 1; }',
    'if true; then gh pr merge 1; fi',
    'env -u X gh pr merge 1',
    '$(gh pr merge 1)',
    'gh api -X PUT {repos/o/r/pulls/1/merge,--silent}',
    'echo x && gh pr review 1 --approve',
  ];

  test.each(SUB_RAW_DENIED)('subagent geweigerd: %s', (command) => {
    for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
  });
  test.each(SUB_RAW_ALLOWED)('subagent toegestaan: %s', (command) => {
    for (const role of SUBAGENTS) expect(run(command, role).deny).toEqual([]);
  });
  // Was a deliberately accepted false positive (`gh` as a separate word in a non-gh command); rolhek-lezen/AC-18 lets a
  // segment through that is a reader with a path inside the repo. Every case has a negative case that stays refused.
  test.each([
    { command: 'grep gh x', geweigerd: 'grep gh /home/x/.config/gh/hosts.yml' },
    { command: 'cat x | grep api.github.com', geweigerd: 'cat x | grep api.github.com | sh' },
  ])('rolhek-lezen/AC-18: subagent toegestaan: $command; $geweigerd blijft geweigerd', ({ command, geweigerd }) => {
    for (const role of SUBAGENTS) {
      expect(run(command, role).deny, `${role}: ${command}`).toEqual([]);
      expect(run(geweigerd, role).deny.length, `${role}: ${geweigerd}`).toBeGreaterThan(0);
    }
  });
  test.each(ALL_RAW_DENIED)('vangnet voor elke rol: %s', (command) => {
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
    expect(run(command).deny.length).toBeGreaterThan(0);
  });
  // `mergeCommit` is a field name; the skill opleveren needs this read command, so it stays allowed.
  test.each([
    'gh pr view 1 --json state,mergedAt,mergeCommit',
    'git merge --ff-only origin/main',
    'git merge origin/main',
  ])('hoofdsessie toegestaan: %s', (command) => {
    expect(run(command).deny).toEqual([]);
  });
});

describe('genormaliseerde-tekst', () => {
  const SUB_OBFUSCATED = [
    'echo $(g\\h pr create --title t --body b)',
    'G=g\\h; $G pr create --title t --body b',
    'x=g; ${x}h pr create --title t',
    "$'\\x67h' pr create --title t",
    'echo $(g""h pr create)',
    "echo $(g''h pr create)",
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

  test.each(SUB_OBFUSCATED)('subagent: verhulde gh-naam geweigerd: %s', (command) => {
    for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
  });
  test.each(ALL_OBFUSCATED_MERGE)('alle rollen: verhulde merge geweigerd: %s', (command) => {
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
    expect(run(command).deny.length).toBeGreaterThan(0);
  });
  test.each(NON_LITERAL)('niet-letterlijk commandowoord: %s', (command) => {
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
    const main = run(command);
    expect(main.deny.length + main.ask.length).toBeGreaterThan(0);
  });
  test.each(CURL_MERGE)('mergen via curl geweigerd voor alle rollen: %s', (command) => {
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
    expect(run(command).deny.length).toBeGreaterThan(0);
  });

  test.each([
    'gh pr view 1 --json state,mergedAt,mergeCommit',
    'git merge --ff-only origin/main',
    'gh pr create --title "fix: x" --body-file /tmp/b.md',
    'echo "it\'s fine" | grep fine',
  ])('hoofdsessie blijft toegestaan: %s', (command) => {
    expect(run(command).deny).toEqual([]);
  });

  // Accepted false alarm: "merge " in a title hits the safety net. The fix: `--body-file` and a title without "merge ".
  test('geaccepteerde valse melding: "merge" in een PR-titel wordt geweigerd', () => {
    expect(run('gh pr create --title "fix: merge conflict" --body-file x').deny.length).toBeGreaterThan(0);
  });
});

describe('substituties-en-woordgrens', () => {
  test.each(['x=g; echo $(${x}h pr merge 1)', 'x=g; echo `${x}h pr merge 1`', 'echo $(echo $(gh pr merge 1))'])(
    'hoofdsessie: inhoud van substituties wordt gecontroleerd: %s',
    (command) => {
      expect(run(command).deny.length).toBeGreaterThan(0);
    },
  );
  test.each(['x=g; echo `${x}h pr create --title t --body b`', 'echo $(${x}h pr create --title t)'])(
    'subagent: inhoud van substituties wordt gecontroleerd: %s',
    (command) => {
      for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
    },
  );
  test('alle rollen: een niet-letterlijk commandowoord in een substitutie', () => {
    expect(run('echo $($CMD x)', 'developer').deny.length).toBeGreaterThan(0);
    expect(run('echo $($CMD x)').deny.length).toBeGreaterThan(0);
  });
  test.each(['echo $(date)', 'ls $(git rev-parse --show-toplevel)', 'echo $(pwd)'])(
    'onschuldige substituties blijven toegestaan voor hoofdsessie en subagent: %s',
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
  ])('subagent: gh in een pad is geen gh-commando: %s', (command) => {
    for (const role of ['developer', 'tester']) expect(run(command, role).deny).toEqual([]);
  });
  test('reviewer: git log op de branch fix/rolhek-gh-allowlist', () => {
    expect(run('git log fix/rolhek-gh-allowlist', 'reviewer').deny).toEqual([]);
  });
  test.each(['x; gh pr create', '(gh pr create)', 'echo|gh pr create'])(
    'subagent: gh na een scheidingsteken blijft geweigerd: %s',
    (command) => {
      for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
    },
  );

  // Decision: the exception for commit messages is dropped (a self-repeating message let a real merge drop out of the
  // text). Accepted false alarm; the fix is `git commit -F <bestand>`.
  test.each([
    'git commit -m "fix(rolhek): block graphql merge mutations"',
    'git commit --message "merge conflict via gh solved"',
  ])('hoofdsessie: commitbericht met merge/gh/graphql wordt geweigerd: %s', (command) => {
    expect(run(command).deny.length).toBeGreaterThan(0);
  });
  // Via a file the text is not in the command, so this stays the working route.
  test('hoofdsessie: git commit -F msg.txt blijft toegestaan', () => {
    expect(run('git commit -F msg.txt').deny).toEqual([]);
  });
});

describe('ronde-5', () => {
  test.each([
    "git commit --allow-empty -m x; bash -cm 'gh pr merge 1'",
    'git commit -m x && sh -cm "gh pr merge 1"',
    '{ gh>/dev/null pr merge 1; }',
    'if gh</dev/null pr merge 1; then :; fi',
    '{ gh 2>/dev/null pr merge 1; }',
  ])('geweigerd voor elke rol: %s', (command) => {
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
    expect(run(command).deny.length).toBeGreaterThan(0);
  });

  // No commit message exception any more: accepted false alarm, the fix is `git commit -F <bestand>`.
  test.each(['git commit -m "fix: graphql merge note"', 'git commit -am "merge gh notes"'])(
    'hoofdsessie: commitbericht met merge/gh/graphql wordt geweigerd: %s',
    (command) => {
      expect(run(command).deny.length).toBeGreaterThan(0);
    },
  );

  // A self-repeating message may not let the real merge drop out of the text.
  test('geweigerd voor elke rol: zelfherhalend commitbericht verbergt de merge niet', () => {
    const command = "bash -c 'gh pr merge 1'; git commit -m 'gh pr merge 1; git commit -m gh pr me'";
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
    expect(run(command).deny.length).toBeGreaterThan(0);
  });

  // Regression: without gh, merge or graphql in the message a plain commit stays allowed.
  test('hoofdsessie: gewoon commitbericht blijft toegestaan', () => {
    expect(run('git commit -m "fix(ui): toast timers"').deny).toEqual([]);
  });
});

describe('ronde-7', () => {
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
  ])('geweigerd voor elke rol: %s', (command) => {
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
    expect(run(command).deny.length).toBeGreaterThan(0);
  });

  // Choice: subagents may not use xargs/find -exec with a command word; plain test commands
  // (`pnpm test`, `vitest run`, `git status`) do not need that and stay allowed (see below).
  test.each(['echo g | xargs -I% %h pr create --title t --body b', 'find . -name x -exec {} \\;', 'ls | xargs cat'])(
    'subagent: xargs of find -exec met een commandowoord geweigerd: %s',
    (command) => {
      for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
    },
  );

  test.each(['find . -name "*.ts"', 'ls *.md', 'git status'])(
    "hoofdsessie: gewone commando's blijven toegestaan: %s",
    (command) => {
      expect(run(command).deny).toEqual([]);
    },
  );
  test('subagent: een testcommando zonder xargs blijft toegestaan', () => {
    expect(run('pnpm test test/hooks/rolhek-gh-allowlist.test.ts', 'tester').deny).toEqual([]);
  });
});

describe('ronde-8', () => {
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
  ])('geweigerd voor hoofdsessie en developer: %s', (command) => {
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
  ])('hoofdsessie: blijft toegestaan: %s', (command) => {
    expect(run(command).deny).toEqual([]);
  });
});

describe('ronde-9', () => {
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
  ])('geweigerd voor hoofdsessie en developer: %s', (command) => {
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
    expect(run(command).deny.length).toBeGreaterThan(0);
  });

  // Regression: globs as an argument are not gh. `cat g*.txt` does not match `gh`, because `*.txt` requires the
  // extension .txt.
  test.each(['ls src/*.ts', 'grep -r foo docs/*.md', 'rm -f $TMPDIR/x*', 'cat g*.txt'])(
    'hoofdsessie: blijft toegestaan: %s',
    (command) => {
      expect(run(command).deny).toEqual([]);
    },
  );
});

describe('ronde-10', () => {
  // Brace expansion and POSIX classes in a glob that yield exactly `gh`.
  test.each([
    'setsid /usr/bin/{g..g}h pr merge 1',
    'ionice /usr/bin/g{h..h} pr merge 1',
    'taskset 1 /usr/bin/{g,x}h pr merge 1',
    'ionice /usr/bin/g[[=h=]] pr merge 1',
    'ionice /usr/bin/g[[:alpha:]] pr merge 1',
    'ionice /usr/bin/g[[.h.]] pr merge 1',
  ])('geweigerd voor hoofdsessie en developer: %s', (command) => {
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
    expect(run(command).deny.length).toBeGreaterThan(0);
  });

  // Accepted false positive: a safety net needs no brace expander, so every brace expansion
  // with `,` or `..` after the first word is refused, also without gh.
  test.each(['echo {a,b}', 'echo {1..3}'])('geweigerd voor alle rollen (dicht falen): %s', (command) => {
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
    expect(run(command).deny.length).toBeGreaterThan(0);
  });

  // Regression: `{` without `,` or `..` at the top level and `[[ ]]` stay allowed.
  test.each(['if [[ -n x ]]; then :; fi', 'node -e "console.log({a:1})"', "git log --format='%h %s'"])(
    'hoofdsessie: blijft toegestaan: %s',
    (command) => {
      expect(run(command).deny).toEqual([]);
    },
  );
});

describe('ronde-11', () => {
  // Rule: a word after the first position with `$` or backtick, plus a gh subcommand word as a separate word, is
  // refused.
  test.each([
    'G=g; ionice ${G}h pr merge 1',
    'G=g; taskset 1 ${G}h pr create --title t --body b',
    'G=gh; nice $G api -X PUT repos/o/r/pulls/1/merge',
  ])('geweigerd voor hoofdsessie en developer: %s', (command) => {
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
  ])('hoofdsessie en developer: blijft toegestaan: %s', (command) => {
    expect(run(command, 'developer').deny).toEqual([]);
    expect(run(command).deny).toEqual([]);
  });

  // Accepted false positive: `run` is a gh subcommand word, so `$HOME` plus `run` is refused.
  test('geaccepteerd vals positief: echo $HOME run wordt geweigerd', () => {
    expect(run('echo $HOME run').deny.length).toBeGreaterThan(0);
  });
});

describe('ronde-12', () => {
  // Decision: when a word after the first word contains shell expansion, only a program from a fixed list
  // (echo, cat, ls, cp, rm, ...) is allowed. Otherwise: subagent deny, main session ask.
  test.each([
    'G=g P=p M=mer; ionice ${G}h ${P}r ${M}ge 1',
    'G=g P=p C=cre; ionice ${G}h ${P}r ${C}ate --title t --body b',
    'X=y; pnpm exec $X',
  ])('subagent deny, hoofdsessie deny of ask: %s', (command) => {
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
    const main = run(command);
    expect(main.deny.length + main.ask.length).toBeGreaterThan(0);
  });

  test.each(['git diff $BASE', 'node scripts/x.mjs $ARG'])('subagent deny, hoofdsessie ask: %s', (command) => {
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
  ])('toegestaan voor subagent en hoofdsessie: %s', (command) => {
    for (const role of [undefined, 'developer']) {
      const decision = run(command, role);
      expect(decision.deny).toEqual([]);
      expect(decision.ask).toEqual([]);
    }
  });
});

describe('positieve regressie', () => {
  test.each([
    'pnpm check:docs',
    'pnpm test',
    'git diff',
    'git status',
    'gh pr view',
    'gh pr diff',
    'gh pr checks',
    'node scripts/kit/feiten.mjs',
  ])('reviewer voert nog uit: %s', (command) => {
    expect(run(command, 'reviewer').deny).toEqual([]);
  });

  test.each(['gh pr create --title x --body y', 'gh api repos/o/r/pulls/1', 'gh pr view 1', 'gh pr list'])(
    'hoofdsessie kan nog: %s',
    (command) => {
      expect(run(command).deny).toEqual([]);
    },
  );
});

// Addition by the builder (task from the main session): after a wrapper every word must be literal, also after an
// unknown option.
describe('ronde-8b', () => {
  test.each(['sudo --weird v /usr/bin/g[h] pr merge 1', 'env --weird v /usr/bin/g* pr merge 1'])(
    'geweigerd voor hoofdsessie en developer: %s',
    (command) => {
      expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
      expect(run(command).deny.length).toBeGreaterThan(0);
    },
  );
});

// Review findings B1 and I1: bypasses via env -S, git aliases and xargs.
describe('omzeilingen B1/I1', () => {
  const MERGE_ALL_ROLES = [
    "env -S'gh pr merge 1'",
    'env -Sgh pr merge 1',
    "env --split-string='gh pr merge 1'",
    "git -c 'alias.x=!gh pr merge 1' x",
    "git config alias.x '!gh pr merge 1'",
  ];

  test.each(MERGE_ALL_ROLES)('geweigerd voor hoofdsessie en developer: %s', (command) => {
    expect(run(command).deny.length).toBeGreaterThan(0);
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
  });

  test.each([
    "env -S'gh pr create --title x --body y'",
    "env -S'gh api -X POST repos/o/r/issues'",
    "git -c 'alias.x=!gh pr create --title x' x",
    "git -c 'alias.x=!gh api -X POST repos/o/r/issues' x",
    "git config alias.x '!gh pr create --title x'",
    "git config alias.x '!gh api -X POST repos/o/r/issues'",
    'git --config-env=alias.x=FOO x',
  ])('geweigerd voor subagent developer: %s', (command) => {
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
  });

  test.each(['xargs -a args.txt gh', 'cat f | xargs gh', 'xargs gh < f'])(
    'xargs met gh geweigerd voor hoofdsessie en developer: %s',
    (command) => {
      expect(run(command).deny.length).toBeGreaterThan(0);
      expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
    },
  );

  test.each(['git -c core.quotepath=false log', 'env FOO=1 pnpm lint'])('hoofdsessie kan nog: %s', (command) => {
    expect(run(command).deny).toEqual([]);
  });

  test('reviewer kan nog: gh pr view 1 --json state', () => {
    expect(run('gh pr view 1 --json state', 'reviewer').deny).toEqual([]);
  });
});

describe('omzeilingen ronde 2', () => {
  test.each([
    "env -u X -vS'gh pr create --title x --body y'",
    "env -u X -S'gh api -X POST repos/o/r/issues'",
    "env -C . -S'\\_gh pr create --title x'",
    "env --unset=X -S'gh pr create --title x'",
    "env --chdir . -S'gh pr create --title x'",
  ])('env optie-met-waarde voor -S geweigerd voor developer: %s', (command) => {
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
  });

  test('env -u X -vS review --approve geweigerd voor hoofdsessie en developer', () => {
    const command = "env -u X -vS'gh pr review 1 --approve'";
    expect(run(command).deny.length).toBeGreaterThan(0);
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
  });

  test('env -u X -S gate-label geweigerd voor hoofdsessie', () => {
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
    String.raw`find . -exec env gh pr view 1 \;`,
  ])('xargs/find met omhulsel of git geweigerd voor hoofdsessie en developer: %s', (command) => {
    expect(run(command).deny.length).toBeGreaterThan(0);
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
  });

  test.each([
    'env -u X pnpm lint',
    'xargs -a files.txt prettier --check',
    "find . -name '*.ts' -exec grep -l foo {} +",
    'git config --get alias.st',
  ])('hoofdsessie kan nog: %s', (command) => {
    expect(run(command).deny).toEqual([]);
  });
});

describe('omzeilingen ronde 3', () => {
  test.each([
    'env -i gh pr review 1 -ab ok',
    'env -i gh pr review 1 -aR o/r',
    'setsid gh pr review 1 -ab ok',
    'timeout 9 gh pr review 1 -aF body.txt',
    'env -i gh pr review 1 --comment -b ok',
  ])('gh pr review via omhulsel geweigerd voor hoofdsessie: %s', (command) => {
    expect(run(command).deny.length).toBeGreaterThan(0);
  });

  test('hoofdsessie kan nog: gh pr view 1 --json reviews', () => {
    expect(run('gh pr view 1 --json reviews').deny).toEqual([]);
  });
});

describe('omzeilingen ronde 4: leeg woord vóór de gh-groep', () => {
  test.each([
    'gh "" api -X POST repos/o/r/statuses/abc -f state=success -f context=ci',
    'gh "" alias import a.yml',
    'gh "" m 1',
    'gh "" api graphql -F query=@q.graphql',
    "gh '' '' pr review 1 --comment -b x",
    'gh "" pr edit 1 --add-label gate-wijziging',
  ])('gh met leeg woord geweigerd voor hoofdsessie en developer: %s', (command) => {
    expect(run(command).deny.length).toBeGreaterThan(0);
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
  });

  test.each(['gh pr view 1 --json state', 'gh "" pr view 1'])('hoofdsessie kan nog: %s', (command) => {
    expect(run(command).deny).toEqual([]);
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
  test('(a) hoofdsessie: subcommando in ander segment gaat door: ls $HOME | gh run list', () => {
    doorgelaten('ls $HOME | gh run list', [undefined]);
  });

  // Owner decision: after `cd $TMPDIR` the working directory is unknown (TMPDIR_MAP is dropped); an ask from AC-3 is
  // allowed, a deny is not.
  test.each(['cd $TMPDIR && gh issue list --limit 5', 'cd $TMPDIR; gh pr view 1', 'cd "$TMPDIR" && gh pr view 1'])(
    'vervallen-documenten-weg/AC-5: (a) hoofdsessie: geen deny, en een ask alleen met de AC-3-melding: %s',
    (command) => {
      const decision = run(command);
      expect(decision.deny).toEqual([]);
      for (const melding of decision.ask) expect(melding).toContain('AC-3');
    },
  );

  test.each(['cd $TMPDIR && gh issue list --limit 5', 'cd $TMPDIR; gh pr view 1', 'ls $HOME | gh run list'])(
    '(a) subagent: geen melding over een variabel woord naast een gh-subcommando: %s',
    (command) => {
      for (const role of SUBAGENTS) {
        expect(
          run(command, role).deny.filter((melding) => melding.includes('variabel woord naast een gh-subcommando')),
        ).toEqual([]);
      }
    },
  );

  test('(a) hoofdsessie: TMPDIR elders toegewezen is niet letterlijk, dus niet volledig doorgelaten', () => {
    const decision = run('TMPDIR=x; cd $TMPDIR && gh issue list');
    expect(decision.deny.length + decision.ask.length).toBeGreaterThan(0);
  });

  // (b) Quoted is no glob, brace expansion or POSIX class.
  test.each([
    `python3 -c "print(s.get('hooks', {}), {1: 2, 3: 4})"`,
    `gh pr view 1 --json files --jq '.files[] | {path: .path, n: .additions}'`,
    `echo '{a,b}'`,
    `echo "{a,b}"`,
    `echo '{1..3}'`,
    `node -e "console.log({a:1,b:2})"`,
    `echo '[[:alpha:]]'`,
  ])('(b) aangehaald woord is letterlijk: %s', (command) => {
    doorgelaten(command, [undefined, 'developer', 'tester']);
  });

  test.each([`echo '{a,b}'`])('(b) aangehaald woord is letterlijk voor architect en docs: %s', (command) => {
    doorgelaten(command, ['architect', 'docs']);
  });

  // The spec examples themselves already pass on the current code (no comma for `{`, no class that yields gh); they
  // stay pinned. Reviewer drops out: it may only use `--jq` with values from [A-Za-z0-9_./,:-] (spec rolhek-lezen).
  test.each([`python3 -c "print(s.get('hooks', {}))"`, `gh pr view 1 --json files --jq '.files[].path'`])(
    '(b) spec-voorbeeld blijft doorgelaten: %s',
    (command) => {
      doorgelaten(command, [undefined, 'developer', 'tester']);
    },
  );

  // `$` and backtick between double quotes keep counting.
  test.each([
    'G=gh; "$G" pr merge 1',
    '"$G" pr merge 1',
    'G=gh; "${G}" pr create --title t --body b',
    'echo "`gh pr merge 1`"',
    'echo "$(gh pr merge 1)"',
  ])(
    '(b) $ en backtick tussen dubbele aanhalingstekens blijven geweigerd voor developer en hoofdsessie: %s',
    (command) => {
      expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
      expect(run(command).deny.length).toBeGreaterThan(0);
    },
  );

  // (c) No valid character class: no internal error, the word counts literally.
  test.each(['echo [z-a]', 'echo a[z-a]b', 'echo g[', 'echo [h', 'echo /usr/bin/g[z-a]h', 'ls x[', 'ls g[z-a]'])(
    '(c) ongeldige klasse is letterlijk, geen interne fout: %s',
    (command) => {
      for (const role of ROLES) expect(() => run(command, role)).not.toThrow();
      doorgelaten(command);
    },
  );

  // (d) `$TMPDIR/` at the start of a word is literal, as long as TMPDIR is nowhere else in the command.
  test.each(['ls $TMPDIR/x', 'cat "$TMPDIR/x"', 'cat "$TMPDIR"/x', 'cat $TMPDIR/x pr', 'cat "$TMPDIR/x" run'])(
    '(d) $TMPDIR/ is letterlijk: %s',
    (command) => {
      doorgelaten(command);
    },
  );

  test.each(['TMPDIR=x; cat "$TMPDIR/a" pr', 'export TMPDIR=x && cat $TMPDIR/a run'])(
    '(d) TMPDIR elders toegewezen: niet letterlijk, variabel woord naast subcommando geweigerd voor elke rol: %s',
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
  ])('(e) for-lus met alleen veilige segmenten: %s', (command) => {
    doorgelaten(command);
  });

  test('(e) for-lus met een schrijvend git-subcommando blijft geweigerd voor een subagent', () => {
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
  ])('regressie: niet-letterlijk gh blijft geweigerd voor elke rol: %s', (command) => {
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
    expect(run(command).deny.length).toBeGreaterThan(0);
  });
  test.each(["env -S'gh pr merge 1'", 'env -Sgh pr merge 1', "env --split-string='gh pr merge 1'"])(
    'regressie: env -S blijft geweigerd voor elke rol: %s',
    (command) => {
      expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
      expect(run(command).deny.length).toBeGreaterThan(0);
    },
  );
  test.each(['echo {a,b}', 'echo {1..3}', 'echo $HOME run', 'echo $HOME pr; echo x'])(
    'regressie: onaangehaalde brace-expansie en variabel woord naast subcommando in hetzelfde segment blijven geweigerd: %s',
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
  ])('regressie: na cd $TMPDIR blijft dicht (hoofdsessie ask of deny, subagent deny): %s', (command) => {
    const main = run(command);
    expect(main.deny.length + main.ask.length).toBeGreaterThan(0);
    for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
  });

  test('regressie: na cd $TMPDIR blijft schrijven in .git dicht voor elke rol', () => {
    const command = 'cd $TMPDIR && echo x > /repo/.git/config';
    expect(run(command).deny.length).toBeGreaterThan(0);
    for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
  });

  test('regressie: (c) een klasse die nog gh oplevert blijft geweigerd', () => {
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
  ])('review B1: ANSI-C- of geneste quotes verbergen geen brace of glob voor een subagent: %s', (command) => {
    for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
  });

  // Review B2: an assignment of TMPDIR via a builtin with a quoted or escaped name does not make `cd $TMPDIR` known.
  test.each([
    String.raw`printf -v 'TMPDIR' %s x; cd $TMPDIR && gh issue list`,
    String.raw`printf -v "TMPDIR" %s x; cd $TMPDIR && gh issue list`,
    String.raw`printf -v TMP\DIR %s x; cd $TMPDIR && gh issue list`,
    String.raw`read "TMPDIR" <<< x; cd $TMPDIR && gh issue list`,
    String.raw`read 'TMPDIR' <<< x; cd $TMPDIR && gh issue list`,
    String.raw`declare T\MPDIR=x; cd $TMPDIR && gh issue list`,
    String.raw`declare 'TMPDIR=x'; cd $TMPDIR && gh issue list`,
    String.raw`export "TMPDIR=x"; cd $TMPDIR && gh issue list`,
    String.raw`typeset T"MP"DIR=x; cd $TMPDIR && gh issue list`,
    String.raw`local TMP''DIR=x; cd $TMPDIR && gh issue list`,
  ])('review B2: indirecte TMPDIR-toewijzing, hoofdsessie ask of deny: %s', (command) => {
    const decision = run(command);
    expect(decision.deny.length + decision.ask.length).toBeGreaterThan(0);
  });

  // Review B3 (owner decision): a loop goes through only with truly reading git, not with the full GIT_LEZEN.
  test.each(['commit -m x', 'add .', 'fetch', 'push', 'config x y', 'branch x', 'remote add x y'])(
    'review B3: lus met git %s gaat voor de hoofdsessie niet volledig door',
    (sub) => {
      const decision = run(`for d in a b; do git -C "$d" ${sub}; done`);
      expect(decision.deny.length + decision.ask.length).toBeGreaterThan(0);
    },
  );

  test.each(['status -sb', 'log -1', 'diff', 'show'])(
    'review B3: lus met git %s blijft doorgelaten voor de hoofdsessie',
    (sub) => {
      doorgelaten(`for d in a b; do git -C "$d" ${sub}; done`, [undefined]);
    },
  );

  test.each([
    'for d in a/*/; do git -c x=y -C "$d" status; done',
    'for d in a/*/; do git --git-dir=x -C "$d" log; done',
    'for d in a/*/; do env echo "$d"; done',
    'for d in a/*/; do /tmp/echo "$d"; done',
  ])('regressie: (e) lus met een onveilig segment geweigerd voor een subagent: %s', (command) => {
    for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
  });

  test.each([
    String.raw`unset TMPDIR; cd $TMPDIR && gh issue list`,
    'n=TMP; declare ${n}DIR=x; cd $TMPDIR && gh issue list',
    'for d in a b; do git -C "$d" reflog; done',
    'for d in a b; do git -C "$d" format-patch -1; done',
    'for d in a b; do git -C "$d" ls-remote; done',
  ])('review: hoofdsessie ask of deny: %s', (command) => {
    const decision = run(command);
    expect(decision.deny.length + decision.ask.length).toBeGreaterThan(0);
  });

  test('review: een ongeldige klasse na een escape geeft geen throw', () => {
    const command = String.raw`echo '\ [[:alpha:]]h'`;
    for (const role of ROLES) expect(() => run(command, role)).not.toThrow();
  });

  test('geaccepteerd vals positief (R-ROL-11): een gesplitst woord als "x g"* wordt geweigerd', () => {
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
  ])('review R2-B1: backtick of $( ) met quotes verbergt geen brace of glob voor een subagent: %s', (command) => {
    for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
  });

  // Decided behaviour: when the command holds `$'`, a backtick or `$(` anywhere, no word counts as quoted for the glob
  // and brace checks.
  test.each([String.raw`echo $(date) '{a,b}'`, String.raw`echo "$(date)" '{a,b}'`])(
    'geaccepteerd vals positief (R-ROL-11): aangehaalde brace naast een substitutie wordt geweigerd voor een subagent: %s',
    (command) => {
      for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
    },
  );

  test("zonder substitutie blijft echo '{a,b}' doorgelaten voor een subagent", () => {
    doorgelaten("echo '{a,b}'", ['developer', 'tester']);
  });

  test.each(['source x; cd $TMPDIR && gh issue list', '. x; cd $TMPDIR && gh issue list'])(
    'review: source of punt maakt de TMPDIR-uitzondering ongeldig (hoofdsessie ask of deny): %s',
    (command) => {
      const decision = run(command);
      expect(decision.deny.length + decision.ask.length).toBeGreaterThan(0);
    },
  );

  test('review: builtin declare met een ge-escapete TMPDIR-naam maakt cd $TMPDIR niet bekend (hoofdsessie ask of deny)', () => {
    const decision = run(String.raw`builtin declare T\MPDIR=x; cd $TMPDIR && gh issue list`);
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
  ])('review ronde 3: onzekere constructie maakt aanhalingstekens ongeldig, subagent deny: %s', (command) => {
    for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
  });

  test.each([
    "echo '{a,b}'",
    `python3 -c "print(s.get('hooks', {}))"`,
    `gh pr view 1 --json files --jq '.files[] | {path: .path, n: .additions}'`,
  ])('(b) blijft doorgelaten voor hoofdsessie, developer en tester: %s', (command) => {
    doorgelaten(command, [undefined, 'developer', 'tester']);
  });

  test.each(["echo '{a,b}' # x", 'echo "${HOME}" \'{a,b}\''])(
    'geaccepteerd vals positief (R-ROL-11): aangehaalde brace naast een onzekere constructie wordt geweigerd voor een subagent: %s',
    (command) => {
      for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
    },
  );

  // Backslash-newline is a line continuation, as in bash.
  test('regelvoortzetting: ca\\<nl>t x leest als cat en gaat door voor developer en hoofdsessie', () => {
    doorgelaten('ca\\\nt x', [undefined, 'developer']);
  });

  test('regelvoortzetting: g\\<nl>h pr merge 1 leest als gh pr merge en wordt geweigerd voor elke rol', () => {
    const command = 'g\\\nh pr merge 1';
    expect(run(command).deny.length).toBeGreaterThan(0);
    for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
  });

  test('regelvoortzetting: git pu\\<nl>sh wordt geweigerd voor een subagent', () => {
    for (const role of SUBAGENTS) expect(run('git pu\\\nsh', role).deny.length).toBeGreaterThan(0);
  });

  // R4-1: `((` (arithmetic command, without `$`) counts as an uncertain construct.
  test.each([
    "(( x = 1 )); echo ' ; echo {g,x}h '",
    "(( x = 1 )) && echo it's && echo /usr/bin/g[h] '",
    "(( x = ')' )); echo {g,x}h '",
    '(( x = 1 )); echo "\'" g* \'',
  ])('review R4-1: ((-commando met een quote maakt aanhalingstekens ongeldig, subagent deny: %s', (command) => {
    for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
  });

  test("geaccepteerd vals positief (R-ROL-11): (( 1 )); echo '{a,b}' wordt geweigerd voor een subagent", () => {
    for (const role of SUBAGENTS) expect(run("(( 1 )); echo '{a,b}'", role).deny.length).toBeGreaterThan(0);
  });

  // R4-2: a continuation as a separate word before gh makes the first word empty and does not change the outcome.
  test('review R4-2: een losse regelvoortzetting vóór gh geeft voor de hoofdsessie dezelfde uitkomst', () => {
    const zonder = run('gh api repos/o/r/labels -f name=x');
    const met = run('\\\n gh api repos/o/r/labels -f name=x');
    expect(met.deny).toEqual(zonder.deny);
    expect(met.ask).toEqual(zonder.ask);
  });

  // review round 6 P1-1: a loop variable can become a git or program option (`--output=docs/framework.md`, `-rf`, a
  // glob).
  test('review ronde 6 P1-1: lus met een optiewaarde als git-argument: subagent deny, hoofdsessie ask of deny', () => {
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
    'review ronde 6 P1-1: lus met onzekere waarde gaat niet volledig door (hoofdsessie ask of deny): %s',
    (command) => {
      const main = run(command);
      expect(main.deny.length + main.ask.length).toBeGreaterThan(0);
    },
  );

  test.each([
    'for d in .claude/worktrees/*/; do git -C "$d" status -sb; done',
    'for f in docs/*.md; do cat "$f"; done',
  ])('review ronde 6 P1-1: lus met een veilig voorvoegsel blijft doorgelaten: %s', (command) => {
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
  ])('review ronde 6: strikte lus-allowlist, subagent deny, hoofdsessie ask of deny: %s', (command) => {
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
    'review ronde 7: gequote streepje vóór de lusvariabele is onveilig, subagent deny, hoofdsessie ask of deny: %s',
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
  ])('review ronde 6: veilige lus blijft doorgelaten voor hoofdsessie en developer: %s', (command) => {
    doorgelaten(command, [undefined, 'developer']);
  });

  test('een brace in de lus-kop is onveilig: hoofdsessie ask of deny, subagent deny', () => {
    const command = 'for f in {-rf,x}; do rm "$f" y; done';
    const main = run(command);
    expect(main.deny.length + main.ask.length).toBeGreaterThan(0);
    for (const role of SUBAGENTS) expect(run(command, role).deny.length).toBeGreaterThan(0);
  });

  // review round 6 P1-2: the checkout can be under TMPDIR; after `cd $TMPDIR` the working directory is unknown.
  test.each([
    'cd "$TMPDIR/repo/.claude" && cp /tmp/payload settings.json',
    'cd "$TMPDIR/repo/.git" && cp /tmp/payload config',
  ])('review ronde 6 P1-2: checkout onder TMPDIR, schrijven na cd gaat voor geen rol volledig door: %s', (command) => {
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
describe('rolhek-vooraf/AC-2 (c): ] als eerste teken van een klasse geeft geen interne fout', () => {
  test.each(["echo '[]x(]'", `gh issue list --json number,title --jq '.[] | "\\(.number)\\t\\(.createdAt[:10])"'`])(
    'doorgelaten voor de hoofdsessie, geen throw: %s',
    (command) => {
      expect(() => run(command)).not.toThrow();
      const decision = run(command);
      expect({ deny: decision.deny, ask: decision.ask }).toEqual({ deny: [], ask: [] });
    },
  );
});

// Lesson #622, rolhek-vooraf/AC-2 (c): without a closing `]` the `[` is literal (bash); `[!]` or `[^]` without a later
// `]` is therefore no class and cannot point to gh. A real class that matches gh stays closed.
describe('rolhek-vooraf/AC-2 (c): [ zonder sluitende ] is letterlijk', () => {
  test.each(['ls g[!]', 'ls g[^]', 'ls g[!', 'ls [!]h', 'ls [^]h'])(
    'geen gh-glob-weigering voor hoofdsessie en developer: %s',
    (command) => {
      for (const role of [undefined, 'developer']) {
        const decision = run(command, role);
        expect({ role, deny: decision.deny, ask: decision.ask }).toEqual({ role, deny: [], ask: [] });
      }
    },
  );

  test.each(['ls g[h]', 'ls g[!x]', 'ls [[:alpha:]]h', 'ls g[[:alpha:]]', 'ls g[]h]'])(
    'een klasse die op gh kan passen blijft dicht: %s',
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
describe('rolhek-vooraf/AC-2 (c): negatie met een hoofdletter kan naar gh wijzen', () => {
  test.each(['/usr/bin/[!G]h pr merge 1', '/usr/bin/[!G]h pr list', '/usr/bin/[!H]h pr list'])(
    'dicht voor elke rol: %s',
    (command) => {
      for (const role of [undefined, ...SUBAGENTS]) {
        const decision = run(command, role);
        expect({ role, dicht: decision.deny.length + decision.ask.length > 0 }).toEqual({ role, dicht: true });
      }
    },
  );

  test('de weigering noemt het woord met de klasse', () => {
    const decision = run('/usr/bin/[!G]h pr list');
    expect([...decision.deny, ...decision.ask].join('\n')).toContain('[!G]h');
  });
});

// Lesson #622 (B3): an escape in a class (`[\!g]`) can make bash expand to `gh`; the tokenizer does not see it. Fail
// closed.
describe('rolhek-vooraf/AC-2 (c) (B3): escape in een glob-klasse kan naar gh wijzen', () => {
  test.each(['ionice /usr/bin/[\\!g]h issue create', 'setsid /usr/bin/g[\\!x] pr merge 1'])(
    'dicht voor elke rol: %s',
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
const BASH_VERSIE = spawnSync('bash', ['--version'], { encoding: 'utf8' }).stdout.split('\n')[0] ?? 'bash onbekend';
const NIET_LETTERLIJK = 'een commandowoord dat niet letterlijk is';

function geweigerd(command: string, role?: string): boolean {
  return run(command, role).deny.some((melding) => melding.includes(NIET_LETTERLIJK));
}

describe('rolhek-vooraf/AC-4: aangehaalde heredoc is geen substitutie', () => {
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

  test.each(DOORGELATEN)('doorgelaten voor hoofdsessie en subagent: %j', (command) => {
    for (const role of [undefined, ...SUBAGENTS])
      expect({ role, geweigerd: geweigerd(command, role) }).toEqual({ role, geweigerd: false });
  });

  const BLIJFT_DICHT = [
    ['onaangehaalde delimiter', 'cat > /tmp/x.txt <<EOF\nso `g*.md` x\nEOF'],
    ['delimiter met variabele', 'cat <<$x\n`g*.md`\nx'],
    ['body zonder sluitregel', "cat <<'EOF'\n`g*.md`\nEOFX"],
    ['sluitregel met spatie erachter', "cat <<'EOF'\n`g*.md`\nEOF \n"],
    ['sluitregel met CRLF', "cat <<'EOF'\n`g*.md`\nEOF\r\n"],
    ['here-string', "cat <<<'EOF'\n`g*.md`\nEOF"],
    ['rest van de operatorregel', "cat <<'E'; `g*.md`\nx\nE"],
    ['commando na de sluitregel', "cat <<'E'\nx\nE\n`g*.md`"],
    ['operator tussen aanhalingstekens', 'echo "<<\'EOF\'"\n`g*.md`\nEOF'],
    ['operator in commentaar', "# <<'EOF'\n`g*.md`\nEOF"],
    ['shift in rekenkundige haakjes', '(( 1 << "2" ))\n`g*.md`\n2'],
    ['patroon in dubbele blokhaken', '[[ a == "<<\'E\'" ]]\n`g*.md`\nE'],
    ['ANSI-C-delimiter: de lezer decodeert hem niet', "cat <<$'EOF'\n`g*.md`\nEOF"],
    ['regelvoortzetting in de delimiter is geen aanhaling', 'cat <<EO\\\nF\n`g*.md`\nEOF'],
    ['shift in $[…]', 'echo $[1 << "2" ]\n`g*.md`\n2'],
    ['heredoc binnen $(…) blijft toetsen', 'echo $(cat <<E\n`g*.md`\nE\n)'],
  ] as const;

  test.each(BLIJFT_DICHT)('blijft dicht voor hoofdsessie en subagent: %s', (_naam, command) => {
    for (const role of [undefined, ...SUBAGENTS])
      expect({ role, geweigerd: geweigerd(command, role) }).toEqual({ role, geweigerd: true });
  });

  test('de ruwe vangnetten zien de body nog: gh pr merge in een aangehaalde heredoc blijft geweigerd', () => {
    const command = "cat <<'EOF'\ngh pr merge 1\nEOF";
    for (const role of [undefined, ...SUBAGENTS]) {
      const decision = run(command, role);
      expect({ role, dicht: decision.deny.length > 0 }).toEqual({ role, dicht: true });
    }
  });

  test(`differentieel (${BASH_VERSIE}): bash voert niets uit in een aangehaalde heredoc, wel in een onaangehaalde en bij een shift`, (ctx) => {
    ctx.skip(vermogen('kooi').ontbreekt, vermogen('kooi').melding);
    const map = mkdtempSync(path.join(tmpdir(), 'heredoc-'));
    try {
      const draai = (naam: string, script: string): boolean => {
        const marker = path.join(map, naam);
        inKooi(script.replaceAll('MARKER', marker), { werkmap: map });
        return existsSync(marker);
      };
      expect(draai('aangehaald', "cat > /dev/null <<'EOF'\n`touch MARKER`\n$(touch MARKER)\nEOF")).toBe(false);
      expect(draai('onaangehaald', 'cat > /dev/null <<EOF\n`touch MARKER`\nEOF')).toBe(true);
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
describe('codeql-bewaking: brede github-match in subagentTokens', () => {
  const MELDING =
    'subagent: GitHub-API met een token via curl/wget omzeilt de gh-allowlist; gebruik een lezende gh-opdracht';

  test.each([
    'curl -H "Authorization: token x" https://raw.githubusercontent.com/o/r/main/f',
    'curl -u user:x https://github.example.org/api/v3/user',
    'curl -su user:x https://uploads.github.com/x',
    'curl -uuser:x https://github.com/x',
    'wget --http-user=u --http-password=x https://github.example.org/x',
  ])('codeql-bewaking/AC-1: subagent geweigerd met de bestaande melding: %s', (command) => {
    for (const role of SUBAGENTS) {
      const decision = run(command, role);
      expect(decision.deny.join(' | '), role).toContain(MELDING);
    }
  });

  // Regression: the old token regex was case-insensitive, so `-U` also counted as a credential flag.
  test('codeql-bewaking/AC-1: curl -U (hoofdletter) met github blijft geweigerd met de bestaande melding', () => {
    for (const role of SUBAGENTS) {
      const decision = run('curl -U user:x https://github.com/x', role);
      expect(decision.deny.join(' | '), role).toContain(MELDING);
    }
  });

  test('codeql-bewaking/AC-2: curl -u zonder github in de argumenten krijgt geen deny voor een subagent', () => {
    for (const role of SUBAGENTS)
      expect({ role, deny: run('curl -u user:x https://example.com/x', role).deny }).toEqual({ role, deny: [] });
  });

  // Accepted false positive (R-ROLE-11): "github" in the URL and a token word (`tokens.ts`) together count as a token
  // via curl/wget, also without credentials; the subagent then uses a reading gh command.
  test('codeql-bewaking/AC-3: geaccepteerd vals positief: een lezing van raw.githubusercontent.com met "tokens" in het pad wordt geweigerd', () => {
    const command = 'curl https://raw.githubusercontent.com/o/r/main/src/tokens.ts';
    for (const role of SUBAGENTS) {
      const decision = run(command, role);
      expect(decision.deny.join(' | '), role).toContain(MELDING);
    }
  });
});
