// Spec starter-guard-commands, part A: one line, one comparison (number 35). The environment is fake; the folder is real,
// so that a folder, a file and a link are what they are. Nothing differs in it, unless a case says so.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';

import { decide } from '../../starter/hooks/guard.mjs';
import { askText, lineText } from '../support/guard-app.ts';

const ON_LIST = ['eslint.config.js', 'lefthook.yml', 'mise.toml', 'package.json', 'scripts/kit/commit-msg.mjs'];
const OTHER = ['src/a.ts', 'src/b.ts', 'a', 'a.ts', 'm', 'p', 'x', 'x.tar', 'test/a.test.ts', '.pr-text/m'];

const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'guard-line-')));
for (const file of [...ON_LIST, ...OTHER]) {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), '{}\n');
}
mkdirSync(path.join(root, 'node_modules/.bin'), { recursive: true });
symlinkSync(path.join(root, 'scripts/kit'), path.join(root, 'link'));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

const base = { root, cwd: root, tmp: '/nonexistent-line-tmp', migrations: () => [], branch: () => 'feat/x' };
const withDiffers = (names: string[]) => ({
  ...base,
  hooks: () => ({ root, files: () => [...ON_LIST], differs: () => [...names] }),
});
const same = withDiffers([]);

function judge(command: string, env: Parameters<typeof decide>[1], role?: string) {
  const agent = role === undefined ? {} : { agent_type: role };
  return decide({ tool_name: 'Bash', tool_input: { command }, ...agent }, env);
}

interface Line {
  readonly sub: 'commit' | 'push';
  readonly command: string;
  readonly role?: string;
}
const commit = (command: string, role?: string): Line =>
  role === undefined ? { sub: 'commit', command } : { sub: 'commit', command, role };
const push = (command: string): Line => ({ sub: 'push', command });

/** "Refused: a call of its own". */
const REFUSED: readonly Line[] = [
  commit('cp x lefthook.yml && git commit -m x'),
  commit('cp x lefthook.yml && git add lefthook.yml && git commit -m x'),
  commit('echo x > lefthook.yml && git commit -m x'),
  commit('mv x eslint.config.js && git commit -m x'),
  push('cp x src/eslint.config.js && git push origin HEAD'),
  commit('rm lefthook.yml; git commit -m x'),
  commit('sed -i s/a/b/ package.json && git commit -m x'),
  commit('tee mise.toml < x && git commit -m x'),
  commit('git rm lefthook.yml && git commit -m x'),
  commit('git mv a lefthook.yml && git commit -m x'),
  commit('mv src src2 && git commit -m x'),
  commit('git mv src src2 && git commit -m x'),
  commit('cp x link/commit-msg.mjs && git commit -m x'),
  commit('cp x test/eslint.config.js && git commit -m x test/a.test.ts', 'tester'),
  commit('ln -s a node_modules/.bin/git && git commit -m x'),
  commit('ln -s a .config && git commit -m x'),
  commit('cd scripts && cp ../x kit/commit-msg.mjs && git commit -m x'),
  commit('timeout 5 cp x lefthook.yml && git commit -m x'),
  commit('pnpm exec cp x lefthook.yml && git commit -m x'),
  commit('cp -r x scripts && git commit -m x'),
  commit('cp -r x src && git commit -m x'),
  commit('tar -xf x.tar && git commit -m x'),
  commit('git switch main && git commit -m x'),
  commit('git switch -c feat/y origin/main && git commit -m x'),
  commit('git checkout -b feat/y main && git commit -m x'),
  commit('git checkout -- a.ts && git commit -m x'),
  commit('git restore --staged a.ts && git commit -m x'),
  commit('git stash && git commit -m x'),
  commit('git reset HEAD~1 && git commit -m x'),
  push('git pull && git push origin HEAD'),
  push('git rebase origin/main && git push origin HEAD'),
  commit('git merge --no-commit origin/main && git commit -F m'),
  push('git cherry-pick a && git push'),
  push('git revert a && git push'),
  commit('git apply p && git commit -m x'),
];

const HERE_DOCUMENT = "cat > .pr-text/m <<'EOF' && git commit -F .pr-text/m\nchore: x\nEOF";

/** "Stays allowed, when nothing differs: one line". */
const ALLOWED = [
  'git status && git commit -m x',
  'git diff && git commit -m x',
  'git fetch origin main && git push origin HEAD',
  'git commit -m x && git push origin HEAD',
  'git switch -c feat/y && git commit -m x',
  'git checkout -b feat/y && git commit -m x',
  'git commit -m x && git switch main',
  'git push origin HEAD && cp x lefthook.yml',
  'mkdir -p src/a && git commit -m x',
  'rm -rf dist && git commit -m x',
  'cp a.ts src/b.ts && git add src/b.ts && git commit -m x',
  'mv src/a.ts src/b.ts && git commit -m x',
  'git mv src/a.ts src/b.ts && git commit -m x',
  'pnpm lint && git commit -m x',
  'pnpm test:unit && git commit -m x',
  HERE_DOCUMENT,
];

describe('a commit or push behind a command that changes the files or the branch', () => {
  test.each(REFUSED)('starter-guard-commands/AC-21: a $sub is refused in `$command`', ({ sub, command, role }) => {
    expect(judge(command, same, role).deny).toContain(lineText(sub));
  });
});

describe('one line when nothing differs', () => {
  test.each(ALLOWED)('starter-guard-commands/AC-22: `%s` passes', (command) => {
    expect(judge(command, same)).toStrictEqual({ deny: [], ask: [] });
  });

  test('starter-guard-commands/AC-22: control, the same environment with a changed lefthook.yml asks', () => {
    const differs = withDiffers(['lefthook.yml']);
    expect(judge('git status && git commit -m x', differs).ask).toContain(askText('commit', 'lefthook.yml'));
  });
});

describe('an environment without hooks', () => {
  const COMMANDS: readonly { command: string; role?: string }[] = [
    ...REFUSED,
    ...ALLOWED.map((command) => ({ command })),
  ];

  test.each(COMMANDS)('starter-guard-commands/AC-23: `$command` gets no text for one line', ({ command, role }) => {
    const out = judge(command, base, role);
    expect(out.deny).not.toContain(lineText('commit'));
    expect(out.deny).not.toContain(lineText('push'));
  });
});
