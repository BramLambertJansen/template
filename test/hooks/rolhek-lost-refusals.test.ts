import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { echteNetwerkvormen } from './netwerkvormen-kit.ts';

// Refusals and questions of the role gate that could disappear while the other tests stayed green, found by switching off
// one part of the gate at a time (docs/plans/backlog/guard-test-strength.md). A row states a command and its verdict, never
// how the gate is built, so it also holds for the shared engine of stage G (framework-refactor P9). The starter guard has
// the same kind of list in test/starter/guard-lost-refusals.test.ts.
const FILES: Record<string, string> = {
  'package.json': JSON.stringify({ name: 'x', scripts: { lint: 'eslint .' }, dependencies: { a: '1' } }, null, 2),
  'docs/template/specs/x.md': '---\nstatus: proposed\n---\n',
  'lefthook.yml': 'x',
  'db/migrations/20261009000000_baseline.sql': 'create table a();',
};
const DIRS = new Set(['src', 'src/core', '.claude', '.git', 'db', 'db/migrations']);
const env = {
  root: '/repo',
  cwd: '/repo',
  config: loadConfig(readFileSync('.claude/gates.json', 'utf8')),
  read: (rel: string) => FILES[rel] ?? null,
  committed: (rel: string) => rel in FILES,
  isDir: (rel: string) => DIRS.has(rel),
  files: (rel: string) => Object.keys(FILES).filter((file) => rel === '' || file.startsWith(`${rel}/`)),
  branch: 'feat/x',
  netwerkvormen: [...echteNetwerkvormen()],
};

type Role = 'developer' | 'architect' | 'reviewer';

function decision(payload: Record<string, unknown>, role?: Role) {
  return decide({ ...payload, ...(role === undefined ? {} : { agent_type: role }) }, env);
}

function verdict(payload: Record<string, unknown>, role?: Role) {
  const out = decision(payload, role);
  if (out.deny.length > 0) return 'deny';
  return out.ask.length > 0 ? 'ask' : 'allow';
}

const bash = (command: string, role?: Role) => verdict({ tool_name: 'Bash', tool_input: { command } }, role);
const each = (words: string, command: (word: string) => string) => words.split(' ').map(command);

type Row = { name: string; commands: string[]; role?: Role };

const DENIED: Row[] = [
  {
    name: 'an operator between two commands',
    commands: ['ls||rm -rf /', 'ls & rm -rf /', 'cat <<-EOF\n\tx\n\tEOF\ngit push origin main'],
  },
  {
    name: 'a push in another form behind a shell word',
    commands: each('if then elif else while until do', (word) => `${word} git push origin feat/x`),
  },
  {
    name: 'a delete outside the repository behind a word that starts another command',
    commands: [
      ...each('sudo env time nohup exec', (word) => `${word} rm $X/x`),
      'nice -n 5 rm ~/.bashrc',
      'timeout 5 rm ~/.bashrc',
      'nohup rm -rf /',
      'if x; then rm $X/x; fi',
      'for f in a b; do rm $f; done',
      'eval "rm $X/x"',
      'bash -c "rm $X/x"',
    ],
  },
  {
    // CHANGED (gate-launchers/AC-14, R-TEST-02: the spec names this row): deny, was "ask or deny".
    name: 'gate-launchers/AC-14: a delete of everything behind a word that starts another command and has an option',
    commands: [
      'sudo -E rm -rf /',
      'sudo --user x rm -rf /',
      'env -u X rm -rf /',
      'env --unset X rm -rf /',
      'nice -5 rm -rf /',
      'exec -c rm -rf /',
    ],
  },
  {
    name: 'a command that another program starts',
    commands: ['find . -exec find {} \\;', 'echo a | xargs sh x', '! npx a b $X', 'env --split-string="ls -l"'],
  },
  {
    name: 'git writes a file with --output',
    commands: [
      ...each('diff show log diff-tree diff-index stash', (sub) => `git ${sub} --output=x`),
      'git log --out=x',
    ],
  },
  {
    name: 'git moves the remote the checks trust',
    commands: each('add remove rm set-head set-branches', (action) => `git remote ${action} origin x`),
  },
  {
    name: 'a push to main behind an option of git with its own value',
    commands: each('--git-dir --work-tree --namespace', (option) => `git ${option} /x push origin main`),
  },
  {
    name: 'an environment variable of git set by a shell word',
    commands: each('export typeset readonly local', (word) => `${word} GIT_DIR`),
  },
  { name: 'an expansion that can name a secret', commands: ['cat {.env,x}', 'cat .[[:alpha:]]nv'] },
  {
    name: 'gh api: a write in every way to give a field, and an address from a variable',
    commands: [
      'gh api repos/o/r/statuses/x -F a=b',
      'gh api repos/o/r/statuses/x --field a=b',
      'gh api repos/o/r/statuses/x --input x',
      "gh api --input x=y graphql -f query='mutation {x}'",
      'gh api "repos/$X/x"',
    ],
  },
  { name: 'gh: an alias, and a form with its own script', commands: ['gh alias set x "issue create"', 'gh pr diff 5'] },
  {
    name: 'a subagent formats more than its own files',
    role: 'architect',
    commands: ['npx prettier --write src', 'pnpm exec prettier --write .', 'pnpm lint --fix'],
  },
  {
    name: 'a subagent hides a command in eval or xargs',
    role: 'architect',
    commands: ['eval "rm .gitmodules"', 'xargs rm < x'],
  },
  { name: 'a developer deletes a spec', role: 'developer', commands: ['rm docs/template/specs/archief/x.md'] },
  { name: 'the reviewer opens a file on another descriptor', role: 'reviewer', commands: ['ls 5<.env'] },
];

// At least a question: a stricter verdict is not a loss.
const ASKED: Row[] = [
  {
    name: 'a file that agents load by themselves, behind a shell word',
    commands: ['time rm .npmrc', 'if x; then rm .npmrc; fi', '! unzip a'],
  },
  { name: 'a target that only the shell knows', commands: ['tee $X', 'tee `x`', 'cd - && rm x', 'cd ~/x && rm x'] },
  {
    name: 'git rewrites files that agents load by themselves',
    commands: [
      'git reset .',
      'git merge -m a*',
      'git checkout-index .',
      'git checkout-index ..',
      ...each('checkout-index restore rm', (sub) => `git ${sub} ?git/x`),
    ],
  },
  {
    name: 'a copy, an archive or a wipe over the repository',
    commands: ['cp --target-directory . x', 'cp -t . x', 'tar x', 'shred .'],
  },
  { name: 'package.json is deleted or emptied', commands: ['rm package.json', 'tee package.json'] },
];

describe('refusals that could disappear unseen', () => {
  test.each(DENIED)('refused: $name', ({ commands, role }) => {
    expect(commands.filter((command) => bash(command, role) !== 'deny')).toEqual([]);
  });
  // Spec guard-hard-core: another rule refuses some of these too, so the verdict alone does not show the push rule.
  test('refused as a push to main: a push behind an option of git with its own value', () => {
    const commands = each('--git-dir --work-tree --namespace', (option) => `git ${option} /x push origin main`);
    const reasons = (command: string) => decision({ tool_name: 'Bash', tool_input: { command } }).deny;
    expect(
      commands.filter((command) => !reasons(command).some((reason) => reason.includes('push to main is forbidden'))),
    ).toEqual([]);
  });
  test.each(ASKED)('asks or refuses: $name', ({ commands, role }) => {
    expect(commands.filter((command) => bash(command, role) === 'allow')).toEqual([]);
  });
  test('asks or refuses: several edits at once in a protected file', () => {
    const edits = [{ old_string: 'x', new_string: 'y' }];
    expect(verdict({ tool_name: 'MultiEdit', tool_input: { file_path: '/repo/lefthook.yml', edits } })).not.toBe(
      'allow',
    );
  });
  test('a read of the own repository passes without a question for the main session only', () => {
    const payload = {
      tool_name: 'Bash',
      tool_input: { command: 'gh api repos/BramLambertJansen/template/pulls/5' },
    };
    expect([decision(payload).allow, decision(payload, 'architect').allow].map(Boolean)).toEqual([true, false]);
  });
});
