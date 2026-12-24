import { describe, expect, test } from 'vitest';
import { decide } from '../../starter/hooks/guard.mjs';

// Refusals and questions of the starter guard that could disappear while every other test stayed green, found by switching
// off one part of the guard at a time (docs/plans/backlog/guard-test-strength.md). A row states a command and its verdict,
// never how the guard is built, so it also holds for the shared engine of stage G (framework-refactor P9).
const env = {
  root: '/repo',
  cwd: '/repo',
  tmp: '/tmp/t',
  migrations: () => ['db/migrations/20260101000000_init.sql'],
  branch: () => 'feat/x',
};

type Role = 'tester' | 'reviewer';

function verdict(payload: Record<string, unknown>, role?: Role, branch = 'feat/x') {
  const out = decide(
    { ...payload, ...(role === undefined ? {} : { agent_type: role }) },
    { ...env, branch: () => branch },
  );
  if (out.deny.length > 0) return 'deny';
  return out.ask.length > 0 ? 'ask' : 'allow';
}

const bash = (command: string, role?: Role, branch?: string) =>
  verdict({ tool_name: 'Bash', tool_input: { command } }, role, branch);
const each = (words: string, command: (word: string) => string) => words.split(' ').map(command);

type Row = { name: string; commands: string[]; role?: Role };

const DENIED: Row[] = [
  {
    name: 'a substitution or an operator without spaces does not hide a command',
    commands: [
      'echo "$(cat x)"',
      'echo "`ls`"',
      "echo $'x'",
      'ls >(cat)',
      'cat<.env',
      'rm\t-rf\t/',
      'ls|rm -rf /',
      'cat x&rm -rf /',
      "''",
      'l\\\ns',
      'cat .[^x]nv',
    ],
  },
  {
    name: 'a shell that reads its commands from elsewhere',
    commands: [
      ...each('zsh dash ksh fish ash csh tcsh', (shell) => shell),
      ...each('ash csh', (shell) => `echo a | xargs ${shell} x`),
      '! csh x',
      '. x',
      'source x',
      'runuser -c "ls"',
    ],
  },
  {
    name: 'a writer that xargs feeds with paths',
    commands: each(
      'rmdir unlink shred truncate mv tee touch mkdir cp install ln rsync unzip',
      (writer) => `echo a | xargs ${writer}`,
    ),
  },
  {
    name: 'a writer after a cd that may not have worked',
    commands: [
      ...each('chmod chown chgrp dd sed perl ruby awk gawk tar bsdtar find', (writer) => `cd src; ${writer} a`),
      'cd src; git fetch',
    ],
  },
  {
    name: 'control flow and shell builtins next to git',
    commands: [
      ...each('if else elif while until', (word) => `${word} git push origin feat/x`),
      ...each('for select case in function fi done esac }', (word) => `${word} x; git status`),
      ...each(
        'trap alias unalias mapfile readarray shopt unset [[ hash enable ulimit umask',
        (word) => `${word} x; git status`,
      ),
    ],
  },
  {
    name: 'control flow next to another program that can write',
    commands: [
      'read y; env ls',
      '! find .',
      '! gh pr view 1',
      ...each('npm yarn pnpm bunx', (launcher) => `! ${launcher}`),
      'let x=rm',
      'readarray x=rm',
    ],
  },
  {
    name: 'removing the whole worktree',
    commands: each('shred rmdir unlink', (program) => `${program} .`),
  },
  {
    name: 'a target that the guard cannot read literally',
    commands: [
      ...each('dd unzip bsdtar truncate', (program) => `${program} $X`),
      ...each('7z 7za', (program) => `${program} x a -o*`),
      'unar -d $TMPDIR/* a',
      'cpio -d $TMPDIR/*',
      'git log -m a*',
      'git -C $TMPDIR rm x',
    ],
  },
  {
    name: 'an archive unpacked over protected files or outside the worktree',
    commands: ['7z x a -o.git', '7za x a -odb', 'unar -d db a', 'cpio -d db', 'bsdtar -xf a -C db', 'tar xf a -C /etc'],
  },
  {
    name: 'a write outside the worktree, into .git or over a generated file',
    commands: [
      'chown a /etc/x',
      'chgrp a /etc/x',
      ...each('perl ruby', (program) => `${program} -i -pe x ..`),
      ...each('awk gawk', (program) => `${program} -i inplace x ..`),
      'ruby -i -pe x $HOME/x',
      'cp --target-directory .. x',
      'tee x/.git/y',
      'git -C x/.git/y rm x',
      'chmod 1 a/b.gen.ts',
      'git apply .',
      'git checkout-index .',
      ...each('ln rsync install', (program) => `find . -exec ${program} {} \\;`),
    ],
  },
  {
    name: 'a program behind a launcher',
    commands: [
      ...each('-y -q --quiet --no --no-install', (flag) => `npx ${flag} rm -rf /`),
      'pnpx -q rm -rf /',
      'npx exec --x rm',
      'npm a g?',
      'foo g?',
    ],
  },
  {
    name: 'CI set through a shell builtin',
    commands: each('declare typeset readonly local', (builtin) => `${builtin} CI`),
  },
  {
    name: 'git options that force, delete or run a program',
    commands: [
      ...each('--del --force-w --force-i', (option) => `git push ${option}`),
      'git --exec-path',
      'git --work-tree /x',
      'git -c a.b=c push origin main',
      'git config -e',
      'git config -t bool branch.main.remote x',
    ],
  },
  {
    name: 'moving main under another name',
    commands: [
      'git pull origin x:main',
      'git symbolic-ref HEAD refs/heads/x',
      ...each('origin/main refs/heads/main', (name) => `git switch -C${name}`),
      ...each('origin/main refs/heads/main', (name) => `git branch -f ${name}`),
    ],
  },
  {
    name: 'gh: automatic landing, the repository itself, a query from a file',
    commands: ['gh pr x --auto', 'gh pr x --admin', 'gh api --method POST repos/o/r', 'gh api graphql @x'],
  },
  {
    // The value of an option is not the endpoint: without that the write below is read as a call to `GET`.
    name: 'gh api: a write behind an option with a value',
    commands: each(
      '-H --header -f -F --field --raw-field --input -q --jq -t --template --hostname --cache -p --preview',
      (option) => `gh api ${option} GET repos/o/r/contents/x -f a=b`,
    ),
  },
  {
    name: 'tester: an environment, a wrapper or another package manager',
    role: 'tester',
    commands: ['doas ls', 'NODE_ENV=x cat a', 'npm test:unit', 'git log -O'],
  },
  {
    name: 'tester: a commit that takes more than the named tests',
    role: 'tester',
    commands: each('--edi --upd --inc --inter --patch --pathspec-file-nul', (option) => `git commit ${option}`),
  },
  { name: 'reviewer: a global git option', role: 'reviewer', commands: ['git -h log'] },
];

const ASKED: Row[] = [
  {
    name: 'find that changes files in place',
    commands: [...each('dd tee chmod chown chgrp', (program) => `find . -exec ${program} {} \\;`), 'find -delete'],
  },
  {
    name: 'config that makes git run a program, behind another option or as a section',
    commands: [
      ...each('-f --fil --blob --type --default', (option) => `git config ${option} b alias.x x`),
      'git config remove-section gpg',
      'git config rename-section y gpg',
    ],
  },
  {
    name: 'other rights, a launcher without a command, a script that cannot be read',
    commands: [
      'doas ls',
      'busybox ls',
      'npx',
      'bunx dev',
      'mise exec',
      'mise exec -x -- ls',
      'bsdtar -F x -tf a',
      "sed -n -e'k' x",
      'gh repo clone o/r a b',
      'git commit -m "x\\\ny"',
    ],
  },
];

describe('refusals that could disappear unseen', () => {
  test.each(DENIED)('refused: $name', ({ commands, role }) => {
    for (const command of commands)
      expect({ command, verdict: bash(command, role) }).toEqual({ command, verdict: 'deny' });
  });
  test.each(ASKED)('asks: $name', ({ commands, role }) => {
    for (const command of commands)
      expect({ command, verdict: bash(command, role) }).toEqual({ command, verdict: 'ask' });
  });
  test('refused: a push of HEAD while main is checked out', () => {
    expect([bash('git push origin HEAD', undefined, 'main'), bash('git push origin HEAD')]).toEqual(['deny', 'allow']);
  });
});

const mcp = (name: string, input: Record<string, unknown> = {}) =>
  verdict({ tool_name: `mcp__x__${name}`, tool_input: input });

describe('MCP tools: every writing word counts', () => {
  test.each([
    ...each('edit save patch apply upload append overwrite', (verb) => verb),
    ...each('files content contents blob dir directories', (noun) => `set_${noun}`),
    ...each('update copy rename remove', (verb) => `${verb}_blob`),
  ])('refused, a file write: %s', (name) => {
    expect(mcp(name)).toBe('deny');
  });
  test.each(
    each(
      'create update delete remove set add submit close assign fork rename archive move copy exec execute trigger dispatch',
      (verb) => `get_issue_${verb}`,
    ),
  )('asks, although the name also reads: %s', (name) => {
    expect(mcp(name)).toBe('ask');
  });
  test('refused: a label in the input', () => {
    expect([mcp('get_thing', { label: 'x' }), mcp('get_thing')]).toEqual(['deny', 'allow']);
  });
});
