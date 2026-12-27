// Spec starter-guard-commands, part D: the options of the programs that copy, move and link, and the real path of a
// target. The folder is real, so that a link is what it is; the environment of AC-45 and of the first half of AC-46 is
// fake beside it.
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, test, vi } from 'vitest';

import { decide } from '../../starter/hooks/guard.mjs';
import { APP, namedIn } from '../support/guard-app.ts';
import { ALLOW, git, hook, put, sandbox } from '../support/guard-entry.ts';

vi.setConfig({ testTimeout: 60_000 });

/** `<d>`, `<n>` and `<m>` of the spec. */
const D = 'db/migrations';
const N = '20260101000000_init.sql';
const M = `${D}/${N}`;

const box = sandbox();
afterAll(() => {
  box.remove();
});

function folderWithLink(): string {
  const root = box.folder();
  for (const file of [M, `src/${N}`, 'src/a.ts', 'a.ts', 'a', 'x', 'docs/a.md']) put(root, file, '-- x\n');
  symlinkSync(`../${D}`, path.join(root, 'docs/m'));
  return root;
}

const envOf = (root: string) => ({
  root,
  cwd: root,
  tmp: '/nonexistent-writer-tmp',
  migrations: () => [M],
  branch: () => 'feat/x',
});
const env = envOf(folderWithLink());
const judge = (command: string, at = env) => decide({ tool_name: 'Bash', tool_input: { command } }, at);

// [the command of the spec, the same command written out]
const AS_WRITTEN_OUT: readonly (readonly [command: string, full: string])[] = [
  [`cp --t ${D} src/${N}`, `cp --target-directory ${D} src/${N}`],
  [`cp --t=${D} src/${N}`, `cp --target-directory ${D} src/${N}`],
  [`cp --target-dir=${D} src/${N}`, `cp --target-directory ${D} src/${N}`],
  [`mv --t=${D} src/${N}`, `mv --target-directory ${D} src/${N}`],
  [`install --t ${D} src/${N}`, `install --target-directory ${D} src/${N}`],
  [`install --target=${D} src/${N}`, `install --target-directory ${D} src/${N}`],
  [`cp -vt${D} src/${N}`, `cp --target-directory ${D} src/${N}`],
  [`cd ${D} && ln -s ../../src/${N}`, `cd ${D} && ln -s ../../src/${N} .`],
];

// No long form to compare with: behind `--` no word is an option, and `rsync` has no folder option.
const LAST_IS_TARGET = [`cp -- -tsrc ${M}`, `rsync -rtv src/${N} ${M}`, `rsync -rtv x ${M}`];

const REAL_PATH = [
  `cp x docs/m/../migrations/${N}`,
  `rm docs/m/../migrations/${N}`,
  `git -C docs/m/.. rm migrations/${N}`,
  `cd docs/m && rm ../migrations/${N}`,
];

const ALLOWED = [
  'cp --t src a.ts',
  'cp --t=src a.ts',
  'cp --no-t a.ts src/c.ts',
  'cp -vtsrc a.ts',
  'ln -s src/a.ts',
  'ln -s a b',
  'cd docs/m && cd .. && rm a.md',
];

describe('the folder of a program that copies, moves or links', () => {
  test.each(AS_WRITTEN_OUT)('starter-guard-commands/AC-45: `%s` is refused as `%s`', (command, full) => {
    const expected = judge(full).deny;
    expect(expected.join('\n')).toContain('(#16)');
    expect(judge(command).deny.join('\n')).toContain('(#16)');
  });

  test.each(LAST_IS_TARGET)('starter-guard-commands/AC-45: `%s` is refused (#16)', (command) => {
    expect(judge(command).deny.join('\n')).toContain('(#16)');
  });

  test.each(REAL_PATH)('starter-guard-commands/AC-45: the real path decides in `%s`', (command) => {
    expect(judge(command).deny.join('\n')).toContain('(#16)');
  });

  test.each(ALLOWED)('starter-guard-commands/AC-45: `%s` passes', (command) => {
    expect(judge(command)).toStrictEqual({ deny: [], ask: [] });
  });
});

/** A folder with `link` to a folder outside it, and `near` to a folder inside it. */
function linkOutside() {
  const root = folderWithLink();
  const outside = path.join(box.folder(), 'far');
  mkdirSync(outside);
  writeFileSync(path.join(root, 'y'), '\n');
  symlinkSync(outside, path.join(root, 'link'));
  symlinkSync('src', path.join(root, 'near'));
  return envOf(root);
}

describe('a `..` behind a link', () => {
  const out = linkOutside();

  test.each(['cp x link/../y', 'rm link/../y', 'git -C link/.. rm y'])(
    'starter-guard-commands/AC-46: `%s` is refused (#18)',
    (command) => {
      expect(judge(command, out).deny.join('\n')).toContain('(#18)');
    },
  );

  test.each(['cp x near/../y', 'rm near/../y'])(
    'starter-guard-commands/AC-46: control, `%s` through a link inside passes',
    (command) => {
      expect(judge(command, out)).toStrictEqual({ deny: [], ask: [] });
    },
  );
});

/** The app with a linked worktree inside it, `j` to a folder of that worktree, and lefthook.yml changed in one. */
function linkIntoWorktree(differs: 'root' | 'linked'): string {
  const root = box.repository(APP);
  git(root, 'worktree', 'add', '-q', '-b', 'wt', '.worktrees/wt');
  symlinkSync('.worktrees/wt/src', path.join(root, 'j'));
  const changed = differs === 'root' ? root : path.join(root, '.worktrees/wt');
  writeFileSync(path.join(changed, 'lefthook.yml'), '# changed\n', { flag: 'a' });
  return root;
}

describe('a link into another worktree', () => {
  test('starter-guard-commands/AC-46: a file that differs in that worktree is named', async () => {
    const answer = await hook(linkIntoWorktree('linked'), 'git -C j/.. commit -m x');
    expect(answer.verdict, answer.reason).toBe('ask');
    expect(namedIn(answer.reason)).toStrictEqual(['lefthook.yml']);
  });

  test('starter-guard-commands/AC-46: a file that differs only outside it gives no question', async () => {
    expect(await hook(linkIntoWorktree('root'), 'git -C j/.. commit -m x')).toStrictEqual(ALLOW);
  });
});
