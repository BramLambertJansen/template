// Spec starter-guard-commands, part A: a commit or push and the files behind the git hooks of an app (number 35).
// Every case but one runs the entry point of the guard on a real git repository with a local origin/main.
import { copyFileSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';

import { decide } from '../../starter/hooks/guard.mjs';
import { APP, APP_MANIFEST, ASKED, BARE, SCRIPTS, askText, manifest } from '../support/guard-app.ts';
import { namedIn, noCompareText, sorted, type Manifest } from '../support/guard-app.ts';
import {
  ESLINT_CANDIDATES,
  PRETTIER_CANDIDATES,
  eslintFile,
  prettierFile,
  readBy,
  readByLefthook,
  sourceOf,
  startedByHooks,
} from '../support/guard-discovery.ts';
import {
  ALLOW,
  commitAsOrigin,
  git,
  gitInput,
  hook,
  initRepository,
  put,
  sandbox,
  type Files,
} from '../support/guard-entry.ts';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const box = sandbox();
afterAll(() => {
  box.remove();
});

const change = (root: string, file: string) => {
  writeFileSync(path.join(root, file), '# changed\n', { flag: 'a' });
};
const drop = (root: string, file: string) => {
  rmSync(path.join(root, file), { recursive: true, force: true });
};
/** The names that a commit is asked about. */
const commitNames = async (root: string) => {
  const answer = await hook(root, 'git commit -m x');
  expect(answer.verdict, answer.reason).toBe('ask');
  return namedIn(answer.reason);
};

describe('a file of the list differs', () => {
  let root = '';
  beforeAll(() => {
    root = box.repository(APP);
    change(root, 'lefthook.yml');
    git(root, 'switch', '-q', '-c', 'feat/x');
  });

  test.concurrent.each(ASKED)(
    'starter-guard-commands/AC-1: a $sub asks: `$command`',
    async ({ sub, command, role }) => {
      const answer = await hook(root, command, role);
      expect(answer.verdict, answer.reason).toBe('ask');
      expect(answer.reason).toContain(askText(sub, 'lefthook.yml'));
    },
  );

  const REFUSED: readonly { command: string; text: string; role?: string }[] = [
    { command: 'git commit --no-verify -m x', text: '--no-verify skips the git hooks (#2)' },
    { command: 'git push origin main', text: 'push to main is refused: use a branch and a pull request (#7)' },
    { command: 'git push --force origin feat/x', text: 'force-push, delete, mirror and --all pushes are refused (#7)' },
    { command: 'git -C ../other commit -m x', text: 'git -C ../other: the directory is outside the worktree (#18)' },
    {
      command: 'git commit -m x src/x.ts',
      text: 'tester: git commit only on paths inside the test paths (#17)',
      role: 'tester',
    },
    { command: 'git push origin HEAD', text: 'tester: git push is not on the tester allow-list (#17)', role: 'tester' },
    { command: 'git commit -m x', text: 'reviewer: git commit is not on the read list (#20)', role: 'reviewer' },
  ];

  test.concurrent.each(REFUSED)(
    'starter-guard-commands/AC-15: `$command` stays refused',
    async ({ command, text, role }) => {
      const answer = await hook(root, command, role);
      expect(answer.verdict).toBe('deny');
      expect(answer.reason).toContain(text);
    },
  );

  test.concurrent.each([
    'git status',
    'git add -A',
    'git diff',
    'git stash',
    'git pull',
    'git rebase origin/main',
    'git fetch origin main',
    'git log --grep "git commit"',
  ])('starter-guard-commands/AC-16: `%s` passes', async (command) => {
    expect(await hook(root, command)).toStrictEqual(ALLOW);
  });
});

/** A branch with changes, committed and not, in every place that is not on the list. */
function busyBranch(): string {
  const root = box.repository(APP);
  git(root, 'switch', '-q', '-c', 'feat/x');
  for (const file of ['src/a.ts', 'test/a.test.ts', 'e2e/a.spec.ts', 'db/a.sql', 'docs/a.md']) change(root, file);
  const scripts = { ...SCRIPTS, foo: 'node foo.js' };
  const dependencies = { zod: '4.0.0', added: '1.0.0' };
  put(root, 'package.json', manifest({ ...APP_MANIFEST, version: '2.0.0', scripts, dependencies }));
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '--no-verify', '-m', 'test: work');
  put(root, 'src/sub/package.json', manifest({ name: 'sub' }));
  for (const file of ['src/new.ts', 'docs/new.md', 'test/new.test.ts', 'notes.txt']) put(root, file, 'new\n');
  change(root, 'src/a.ts');
  return root;
}

describe('changes that are not on the list', () => {
  let root = '';
  beforeAll(() => {
    root = busyBranch();
  });

  test.concurrent.each(ASKED)('starter-guard-commands/AC-2: a $sub passes: `$command`', async ({ command, role }) => {
    expect(await hook(root, command, role)).toStrictEqual(ALLOW);
  });

  test('starter-guard-commands/AC-2: control, the same branch with a changed lefthook.yml asks', async () => {
    const control = busyBranch();
    change(control, 'lefthook.yml');
    expect(await commitNames(control)).toStrictEqual(['lefthook.yml']);
  });
});

const ENDINGS = ['js', 'mjs', 'cjs', 'ts', 'mts', 'cts'];
const EVERY_FOLDER = [
  ...ENDINGS.map((ext) => `eslint.config.${ext}`),
  '.prettierrc',
  ...['json', 'yml', 'yaml', 'json5', 'toml', ...ENDINGS].map((ext) => `.prettierrc.${ext}`),
  ...ENDINGS.map((ext) => `prettier.config.${ext}`),
  'package.yaml',
];
const FIXED = [
  ...['lefthook.yml', '.lefthook.toml', 'lefthook-local.yaml', '.lefthook-local.json'],
  ...['.config/lefthook.yml', '.config/lefthook-local.yml'],
  ...['pnpm-workspace.yaml', '.npmrc', '.pnpmfile.cjs', '.pnpmfile.mjs', '.pnp.cjs'],
  ...['mise.toml', 'mise.local.toml', '.miserc.toml', '.tool-versions', '.config/mise.toml'],
  ...['mise/config.toml', 'mise/conf.d/a.toml', '.mise/config.toml', '.mise/conf.d/a.toml'],
  ...['.config/mise/config.toml', '.config/mise/conf.d/a.toml'],
  ...['scripts/kit/commit-msg.mjs', 'scripts/kit/main-achterstand.mjs', 'scripts/kit/betterleaks.toml'],
  'rails/eslint/klassen-kit.mjs',
  'rails/eslint/file-system-race.mjs',
];
const BY_BYTES = [...FIXED, ...EVERY_FOLDER, ...EVERY_FOLDER.map((name) => `src/deep/${name}`)];

/** At most ten names per run, so that the question names every one. */
const tens = (names: readonly string[]) =>
  Array.from({ length: Math.ceil(names.length / 10) }, (_, i) => names.slice(i * 10, i * 10 + 10));
const BATCHES = tens(BY_BYTES).map((batch, i) => [i + 1, batch] as const);

function newFiles(names: readonly string[], ignored: boolean): string {
  const root = box.repository(BARE);
  if (ignored) put(root, '.gitignore', `node_modules/\n${names.map((name) => `/${name}`).join('\n')}\n`);
  for (const name of names) put(root, name, '# new\n');
  return root;
}

describe('a new file of the list that is compared by bytes', () => {
  test.concurrent.each(BATCHES)('starter-guard-commands/AC-3: batch %i is named', async (_i, batch) => {
    expect(await commitNames(newFiles(batch, false))).toStrictEqual(sorted(batch));
  });

  test.concurrent.each(BATCHES)('starter-guard-commands/AC-3: batch %i is named when ignored', async (_i, batch) => {
    expect(await commitNames(newFiles(batch, true))).toStrictEqual(sorted(batch));
  });
});

const ON_MAIN = [
  'lefthook.yml',
  'mise.toml',
  'scripts/kit/commit-msg.mjs',
  'scripts/kit/main-achterstand.mjs',
  'scripts/kit/betterleaks.toml',
  'rails/eslint/klassen-kit.mjs',
  'eslint.config.js',
  'src/eslint.config.js',
  '.prettierrc',
  'package.yaml',
];

describe('a file of the list that origin/main has', () => {
  test.each([
    ['changed', change],
    ['removed', drop],
  ])('starter-guard-commands/AC-4: a file that is %s is named', async (_what, mutate) => {
    const root = box.repository(APP);
    for (const file of ON_MAIN) mutate(root, file);
    expect(await commitNames(root)).toStrictEqual(sorted(ON_MAIN));
  });

  test('starter-guard-commands/AC-4: a link to a file with the same bytes is named', async () => {
    const root = box.repository(APP);
    ON_MAIN.forEach((file, i) => {
      put(root, `copies/${String(i)}`, '');
      copyFileSync(path.join(root, file), path.join(root, `copies/${String(i)}`));
      drop(root, file);
      symlinkSync(path.join(root, `copies/${String(i)}`), path.join(root, file));
    });
    expect(await commitNames(root)).toStrictEqual(sorted(ON_MAIN));
  });

  const behind = (root: string, folder: string) => {
    renameSync(path.join(root, folder), path.join(root, `${folder}-real`));
    symlinkSync(path.basename(`${folder}-real`), path.join(root, folder));
  };

  test('starter-guard-commands/AC-4: a file behind a folder that is a link is named', async () => {
    const root = box.repository(APP);
    for (const folder of ['scripts/kit', 'rails/eslint', 'mise']) behind(root, folder);
    expect(await commitNames(root)).toStrictEqual([
      'mise/config.toml',
      'rails/eslint/klassen-kit.mjs',
      'scripts/kit/betterleaks.toml',
      'scripts/kit/commit-msg.mjs',
      'scripts/kit/main-achterstand.mjs',
    ]);
  });

  test('starter-guard-commands/AC-4: a file of every folder behind a linked folder is named', async () => {
    const root = box.repository(APP);
    behind(root, 'src');
    expect(await commitNames(root)).toContain('src/eslint.config.js');
  });

  test.each([
    ['.config', 'lefthook.yml', '.config/lefthook.yml'],
    ['mise', 'config.toml', 'mise/config.toml'],
    ['scripts/kit', 'commit-msg.mjs', 'scripts/kit/commit-msg.mjs'],
  ])('starter-guard-commands/AC-5: a new file behind the link %s is named', async (folder, file, name) => {
    const root = box.repository(BARE);
    put(root, `elsewhere/${file}`, '# new\n');
    put(root, 'scripts/.keep', '');
    symlinkSync(path.join(root, 'elsewhere'), path.join(root, folder));
    expect(await commitNames(root)).toStrictEqual([name]);
  });
});

const appWith = (over: Partial<Manifest>) => manifest({ ...APP_MANIFEST, ...over });
const scriptsWith = (over: Record<string, string>) => appWith({ scripts: { ...SCRIPTS, ...over } });
const scriptsWithout = (name: string) =>
  appWith({ scripts: Object.fromEntries(Object.entries(SCRIPTS).filter(([each]) => each !== name)) });
const CHECKS = ['lint', 'typecheck', 'test:unit'];

interface Written {
  readonly what: string;
  readonly files: Files;
  readonly file: string;
  readonly content: string;
  readonly name: string;
}
type Target = Pick<Written, 'file' | 'content' | 'name'>;

const written = (what: string, files: Files, target: Target): Written => ({ what, files, ...target });
const scriptName = (name: string) => `package.json (script ${name})`;
const inRoot = (content: string, name = 'package.json (prettier)'): Target => ({ file: 'package.json', content, name });
const inFolder = (folder: string, content: string, name = `${folder}/package.json (prettier)`): Target => ({
  file: `${folder}/package.json`,
  content,
  name,
});

const WRITTEN: readonly Written[] = [
  ...CHECKS.map((name) =>
    written(`another text of ${name}`, APP, inRoot(scriptsWith({ [name]: 'true' }), scriptName(name))),
  ),
  ...CHECKS.map((name) => written(`${name} removed`, APP, inRoot(scriptsWithout(name), scriptName(name)))),
  written('a new prettier key', BARE, inRoot(manifest({ name: 'app', prettier: {} }))),
  written('a changed prettier key', APP, inRoot(appWith({ prettier: { semi: false } }))),
  written('a removed prettier key', APP, inRoot(appWith({ prettier: undefined }))),
  written('a new key in a subfolder', APP, inFolder('e2e', manifest({ name: 'e2e', prettier: {} }))),
  written('a changed key in a subfolder', APP, inFolder('src', manifest({ name: 'src', prettier: { semi: true } }))),
  written('a removed key in a subfolder', APP, inFolder('src', manifest({ name: 'src' }))),
  written('a root file that is no object', APP, inRoot('[]\n', 'package.json')),
  written('a root file that is no JSON', APP, inRoot('{ no json\n', 'package.json')),
  written('a subfolder file that is no object', APP, inFolder('src', '[]\n', 'src/package.json')),
];

describe('package.json', () => {
  test.concurrent.each(WRITTEN)('starter-guard-commands/AC-6: $what', async ({ files, file, content, name }) => {
    const root = box.repository(files);
    put(root, file, content);
    expect(await commitNames(root)).toStrictEqual([name]);
  });

  const HOOKED = CHECKS.flatMap((name) => ['pre', 'post'].map((form) => [form, name] as const));

  test.concurrent.each(HOOKED)('starter-guard-commands/AC-6: a new %s form of %s', async (form, name) => {
    const root = box.repository(APP);
    put(root, 'package.json', scriptsWith({ [`${form}${name}`]: 'true' }));
    expect(await commitNames(root)).toStrictEqual([`package.json (script ${form}${name})`]);
  });

  test('starter-guard-commands/AC-6: a removed file is named with its key and its scripts', async () => {
    const root = box.repository(APP);
    drop(root, 'package.json');
    expect(await commitNames(root)).toStrictEqual([
      'package.json (prettier)',
      'package.json (script lint)',
      'package.json (script test:unit)',
      'package.json (script typecheck)',
    ]);
  });
});

const stagedOnly = (root: string, file: string, content: string) => {
  const before = readFileSync(path.join(root, file), 'utf8');
  put(root, file, content);
  git(root, 'add', file);
  put(root, file, before);
};

describe('the version in the index', () => {
  const STAGED = [
    ['lefthook.yml', '# staged\n', 'lefthook.yml'],
    ['package.json', scriptsWith({ lint: 'true' }), 'package.json (script lint)'],
  ] as const;

  test.each(STAGED)('starter-guard-commands/AC-7: %s differs only in the index', async (file, content, name) => {
    const root = box.repository(APP);
    stagedOnly(root, file, content);
    expect(await commitNames(root)).toStrictEqual([`${name} (staged)`]);
  });

  test.each(STAGED)('starter-guard-commands/AC-7: %s differs only in the worktree', async (file, content, name) => {
    const root = box.repository(APP);
    put(root, file, content);
    expect(await commitNames(root)).toStrictEqual([name]);
  });

  test('starter-guard-commands/AC-7: an entry that is not merged', async () => {
    const root = box.repository(APP);
    const blob = git(root, 'rev-parse', 'HEAD:lefthook.yml');
    const stages = [1, 2, 3].map((stage) => `100644 ${blob} ${String(stage)}\tlefthook.yml\n`).join('');
    const lines = `0 ${'0'.repeat(40)}\tlefthook.yml\n${stages}`;
    gitInput(root, lines, 'update-index', '--index-info');
    expect(await commitNames(root)).toStrictEqual(['lefthook.yml (staged)']);
  });

  test('starter-guard-commands/AC-7: an entry that is no regular file', async () => {
    const root = box.repository(APP);
    const blob = git(root, 'rev-parse', 'HEAD:lefthook.yml');
    git(root, 'update-index', '--cacheinfo', `120000,${blob},lefthook.yml`);
    expect(await commitNames(root)).toStrictEqual(['lefthook.yml (staged)']);
  });
});

const PROGRAMS = ['gh', 'git', 'node', 'sh', 'bash'].map((name) => `node_modules/.bin/${name}`);

/** Other programs, and a package with configs of its own. */
function installed(): string {
  const root = box.repository(APP);
  for (const name of ['eslint', 'prettier', 'tsc', 'lefthook']) put(root, `node_modules/.bin/${name}`, '#!\n');
  put(root, 'node_modules/pkg/eslint.config.js', 'export default [];\n');
  put(root, 'node_modules/pkg/.prettierrc', '{}\n');
  put(root, 'node_modules/pkg/package.json', manifest({ name: 'pkg', prettier: {} }));
  return root;
}

describe('node_modules', () => {
  test('starter-guard-commands/AC-8: each of the five programs is named', async () => {
    const root = box.repository(APP);
    for (const file of PROGRAMS) put(root, file, '#!\n');
    expect(await commitNames(root)).toStrictEqual(sorted(PROGRAMS));
  });

  test('starter-guard-commands/AC-8: other programs and the config of a package pass', async () => {
    expect(await hook(installed(), 'git commit -m x')).toStrictEqual(ALLOW);
  });

  test('starter-guard-commands/AC-8: control, one of the five beside them is named', async () => {
    const root = installed();
    put(root, 'node_modules/.bin/sh', '#!\n');
    expect(await commitNames(root)).toStrictEqual(['node_modules/.bin/sh']);
  });

  test('starter-guard-commands/AC-8: a config under node_modules that git tracks counts', async () => {
    const root = installed();
    git(root, 'add', '-f', 'node_modules/pkg/eslint.config.js');
    git(root, 'commit', '-q', '--no-verify', '-m', 'test: tracked');
    git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    change(root, 'node_modules/pkg/eslint.config.js');
    expect(await commitNames(root)).toStrictEqual(['node_modules/pkg/eslint.config.js']);
  });
});

/** A branch with work of its own, behind a main that changed, added and removed a file of the list. */
function behindMain(): string {
  const root = box.repository(APP);
  git(root, 'switch', '-q', '-c', 'feat/x');
  change(root, 'src/a.ts');
  git(root, 'commit', '-q', '--no-verify', '-a', '-m', 'test: work');
  git(root, 'switch', '-q', 'main');
  change(root, 'lefthook.yml');
  put(root, '.lefthook.yml', '# added\n');
  drop(root, 'mise.toml');
  commitAsOrigin(root, 'test: main moves');
  git(root, 'switch', '-q', 'feat/x');
  return root;
}

const passes = async (root: string) => {
  for (const command of ['git commit -m x', 'git push origin HEAD'])
    expect(await hook(root, command), command).toStrictEqual(ALLOW);
};

describe('a branch behind main', () => {
  test('starter-guard-commands/AC-9: passes before, during and after the merge of main', async () => {
    const root = behindMain();
    await passes(root);
    git(root, 'merge', '-q', '--no-commit', '--no-ff', 'refs/remotes/origin/main');
    await passes(root);
    git(root, 'commit', '-q', '--no-verify', '-m', 'test: merged');
    await passes(root);
  });

  test('starter-guard-commands/AC-9: control, a change of its own there asks', async () => {
    const root = behindMain();
    change(root, 'lefthook.yml');
    expect(await commitNames(root)).toStrictEqual(['lefthook.yml']);
  });
});

/** origin/main shares no commit with HEAD and has another mise.toml. */
function unrelatedMain(): string {
  const root = box.repository(APP);
  git(root, 'switch', '-q', '--orphan', 'other');
  git(root, 'checkout', 'main', '--', '.');
  change(root, 'mise.toml');
  commitAsOrigin(root, 'test: unrelated');
  git(root, 'switch', '-q', '-f', 'main');
  return root;
}

describe('the two trusted states', () => {
  test('starter-guard-commands/AC-10: only what differs from the merge-base is named', async () => {
    const root = box.repository(APP);
    git(root, 'switch', '-q', '-c', 'feat/x');
    git(root, 'switch', '-q', 'main');
    change(root, 'lefthook.yml');
    change(root, 'mise.toml');
    commitAsOrigin(root, 'test: main moves');
    const lefthook = readFileSync(path.join(root, 'lefthook.yml'), 'utf8');
    git(root, 'switch', '-q', 'feat/x');
    put(root, 'lefthook.yml', lefthook);
    expect(await commitNames(root)).toStrictEqual(['lefthook.yml']);
  });

  test('starter-guard-commands/AC-10: without a merge-base origin/main decides and names', async () => {
    expect(await commitNames(unrelatedMain())).toStrictEqual(['mise.toml']);
  });

  const NO_COMPARISON = [
    ['commit', 'git commit -m x'],
    ['push', 'git push origin HEAD'],
  ] as const;

  test.each(NO_COMPARISON)('starter-guard-commands/AC-11: without origin/main a %s asks', async (sub, command) => {
    const root = box.repository(APP);
    git(root, 'switch', '-q', '-c', 'feat/x');
    drop(root, '.git/refs/remotes/origin/main');
    const answer = await hook(root, command);
    expect(answer.verdict, answer.reason).toBe('ask');
    expect(answer.reason).toContain(noCompareText(sub));
  });

  test.each(NO_COMPARISON)('starter-guard-commands/AC-12: with an unreadable index a %s asks', async (sub, command) => {
    const root = box.repository(APP);
    git(root, 'switch', '-q', '-c', 'feat/x');
    put(root, '.git/index', 'no index\n');
    const answer = await hook(root, command);
    expect(answer.verdict, answer.reason).toBe('ask');
    expect(answer.reason).toContain(noCompareText(sub));
  });
});

/** The app with a linked worktree inside it, and lefthook.yml changed in one of the two. */
function twoWorktrees(differs: 'root' | 'linked'): { root: string; linked: string } {
  const root = box.repository(APP);
  git(root, 'worktree', 'add', '-q', '-b', 'wt', '.worktrees/wt');
  const linked = path.join(root, '.worktrees/wt');
  change(differs === 'root' ? root : linked, 'lefthook.yml');
  return { root, linked };
}

type Place = readonly [session: 'root' | 'root/src' | 'linked', command: string];
const IN_ROOT: readonly Place[] = [
  ['root', 'git commit -m x'],
  ['root/src', 'git commit -m x'],
];
const IN_LINKED: readonly Place[] = [
  ['linked', 'git commit -m x'],
  ['root', 'git -C .worktrees/wt commit -m x'],
  ['root', 'cd .worktrees/wt && git commit -m x'],
];

describe('the worktree in which git works', () => {
  test.each([
    ['root', IN_ROOT, IN_LINKED],
    ['linked', IN_LINKED, IN_ROOT],
  ] as const)('starter-guard-commands/AC-13: a file that differs in the %s worktree', async (differs, asks, not) => {
    const made = twoWorktrees(differs);
    const cwd = { root: made.root, 'root/src': path.join(made.root, 'src'), linked: made.linked };
    for (const [session, command] of asks) {
      const answer = await hook(cwd[session], command);
      expect(answer.verdict, `${session}: ${command}`).toBe('ask');
      expect(namedIn(answer.reason), `${session}: ${command}`).toStrictEqual(['lefthook.yml']);
    }
    for (const [session, command] of not)
      expect(await hook(cwd[session], command), `${session}: ${command}`).toStrictEqual(ALLOW);
  });
});

function nested(): { root: string; inner: string } {
  const root = box.repository(APP);
  const inner = path.join(root, 'inner');
  initRepository(inner, APP);
  return { root, inner };
}
const INNER = ['git -C inner commit -m x', 'cd inner && git commit -m x'];

describe('another repository inside the worktree', () => {
  test('starter-guard-commands/AC-14: a file that differs only outside gives no question', async () => {
    const { root } = nested();
    change(root, 'lefthook.yml');
    for (const command of INNER) expect(await hook(root, command), command).toStrictEqual(ALLOW);
  });

  test('starter-guard-commands/AC-14: a file that differs only inside is named', async () => {
    const { root, inner } = nested();
    change(inner, 'lefthook.yml');
    for (const command of INNER) {
      const answer = await hook(root, command);
      expect(answer.verdict, command).toBe('ask');
      expect(namedIn(answer.reason), command).toStrictEqual(['lefthook.yml']);
    }
  });

  test('starter-guard-commands/AC-14: without an origin/main inside there is no comparison', async () => {
    const { root, inner } = nested();
    drop(inner, '.git/refs/remotes/origin/main');
    for (const command of INNER) {
      const answer = await hook(root, command);
      expect(answer.verdict, command).toBe('ask');
      expect(answer.reason, command).toContain(noCompareText('commit'));
    }
  });
});

const itself = (root: string, place: string) => {
  symlinkSync(path.basename(place), path.join(root, place));
};

describe('a fixed place that cannot be read', () => {
  const CASES = ['.config', 'mise.toml'].flatMap((place) =>
    (
      [
        ['commit', 'git commit -m x'],
        ['push', 'git push origin HEAD'],
      ] as const
    ).map(([sub, command]) => ({ place, sub, command })),
  );

  test.each(CASES)('starter-guard-commands/AC-42: $place links to itself, a $sub asks', async (each) => {
    const root = box.repository(BARE);
    git(root, 'switch', '-q', '-c', 'feat/x');
    itself(root, each.place);
    const answer = await hook(root, each.command);
    expect(answer.verdict, answer.reason).toBe('ask');
    expect(answer.reason).toContain(noCompareText(each.sub));
  });

  test('starter-guard-commands/AC-42: a fixed place that is not there gives no question', async () => {
    const root = box.repository(BARE);
    git(root, 'switch', '-q', '-c', 'feat/x');
    await passes(root);
  });
});

describe('an environment without hooks', () => {
  const env = { root: '/repo', cwd: '/repo', tmp: '/tmp/t', migrations: () => [], branch: () => 'feat/x' };

  test.each(['git commit -m x', 'git push origin HEAD'])('starter-guard-commands/AC-17: `%s` passes', (command) => {
    expect(decide({ tool_name: 'Bash', tool_input: { command } }, env)).toStrictEqual({ deny: [], ask: [] });
  });
});

describe('what the git hooks of the starter start', () => {
  const started = startedByHooks();

  test('starter-guard-commands/AC-18: the files and scripts that are found', () => {
    expect(started).toStrictEqual({
      files: [
        'rails/eslint/file-system-race.mjs',
        'rails/eslint/klassen-kit.mjs',
        'scripts/kit/betterleaks.toml',
        'scripts/kit/commit-msg.mjs',
        'scripts/kit/main-achterstand.mjs',
      ],
      scripts: ['lint', 'test:unit', 'typecheck'],
    });
  });

  test('starter-guard-commands/AC-18: a change of each of them gives a question', async () => {
    const texts = started.files.map((file) => [file, readFileSync(sourceOf(file) ?? '', 'utf8')] as const);
    const scripts = Object.fromEntries(started.scripts.map((name) => [name, `run ${name}`]));
    const root = box.repository({ ...BARE, ...Object.fromEntries(texts), 'package.json': appWith({ scripts }) });
    for (const file of started.files) change(root, file);
    const other = Object.fromEntries(started.scripts.map((name) => [name, 'true']));
    put(root, 'package.json', appWith({ scripts: other }));
    const names = started.scripts.map((name) => `package.json (script ${name})`);
    expect(await commitNames(root)).toStrictEqual(sorted([...started.files, ...names]));
  });
});

const nameOf = (file: string) => (file === 'package.json' ? 'package.json (prettier)' : file);

/** Each of these names, new, is named by the question. */
async function allAsked(files: readonly string[]): Promise<void> {
  for (const batch of tens(files)) {
    const root = box.repository(BARE);
    for (const file of batch) {
      const manifestText = manifest({ name: 'app', prettier: {} });
      put(root, file, file === 'package.json' ? manifestText : '# new\n');
    }
    expect(await commitNames(root)).toStrictEqual(sorted(batch.map(nameOf)));
  }
}

const LEFTHOOK_READS = [
  ...['lefthook', '.lefthook', 'lefthook-local', '.lefthook-local'],
  ...['.config/lefthook', '.config/lefthook-local'],
].flatMap((name) => ['yml', 'yaml', 'toml', 'json', 'jsonc'].map((ext) => `${name}.${ext}`));

describe('the names that the installed tools read', () => {
  test('starter-guard-commands/AC-19: what lefthook reads gives a question', async () => {
    const read = readByLefthook(box.folder());
    // The whole set, so that a probe that lefthook cannot parse does not drop a name without notice.
    expect(sorted(read)).toStrictEqual(sorted(LEFTHOOK_READS));
    await allAsked(read);
  });

  test('starter-guard-commands/AC-19: what Prettier reads gives a question', async () => {
    const read = await readBy(PRETTIER_CANDIDATES, box.folder, prettierFile);
    expect(read).toEqual(expect.arrayContaining(['.prettierrc', 'prettier.config.mjs', 'package.json']));
    await allAsked(read);
  });

  test('starter-guard-commands/AC-19: what ESLint reads gives a question', async () => {
    const read = await readBy(ESLINT_CANDIDATES, box.folder, eslintFile);
    expect(read).toEqual(expect.arrayContaining(['eslint.config.js', 'eslint.config.cts']));
    await allAsked(read);
  });
});

/** Twelve names that differ: changed tracked files, new files, one only in the index and a script of package.json. */
function twelveDiffer(): string {
  const root = box.repository(APP);
  stagedOnly(root, 'eslint.config.js', '# staged\n');
  const changed = ['.npmrc', '.prettierrc', 'lefthook.yml', 'mise.toml', 'package.yaml', 'src/eslint.config.js'];
  for (const file of [...changed, 'scripts/kit/commit-msg.mjs']) change(root, file);
  put(root, 'package.json', scriptsWith({ lint: 'true' }));
  for (const folder of ['zz', 'mm', 'aa']) put(root, `${folder}/eslint.config.js`, '# new\n');
  return root;
}

describe('more than ten names', () => {
  test('starter-guard-commands/AC-20: the first ten of all of them in sorted order and the number of the rest', async () => {
    const answer = await hook(twelveDiffer(), 'git commit -m x');
    const first = [
      '.npmrc',
      '.prettierrc',
      'aa/eslint.config.js',
      'eslint.config.js (staged)',
      'lefthook.yml',
      'mise.toml',
      'mm/eslint.config.js',
      'package.json (script lint)',
      'package.yaml',
      'scripts/kit/commit-msg.mjs',
    ];
    expect(answer.verdict, answer.reason).toBe('ask');
    expect(answer.reason).toBe(askText('commit', `${first.join(', ')} and 2 more`));
  });
});

const LESSON_APP: Files = {
  ...BARE,
  'package.json': manifest({ name: 'app', scripts: { 'issue:leerpunt': 'node scripts/kit/app-lesson.mjs' } }),
  'scripts/kit/app-lesson.mjs': '// kit\n',
  'scripts/kit/lesson-lint.mjs': '// kit\n',
  'scripts/kit/kit-card.mjs': '// kit\n',
};
const LESSON = 'pnpm issue:leerpunt create .pr-text/title .pr-text/body --opens-app=no';

describe('the lesson command and a fixed place that cannot be read', () => {
  test('starter-guard-commands/AC-42: mise.toml links to itself, the lesson command asks', async () => {
    const root = box.repository(LESSON_APP);
    expect(await hook(root, LESSON)).toStrictEqual(ALLOW);
    itself(root, 'mise.toml');
    const answer = await hook(root, LESSON);
    expect(answer.verdict, answer.reason).toBe('ask');
    expect(answer.reason).toContain('(#34)');
  });
});
