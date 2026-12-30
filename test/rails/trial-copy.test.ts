import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { FENCE, closingFence } from '../../scripts/kit/markdown.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { GIT_ENV } from '../support/git-env';

// The copy a skill trial runs on (spec skill-trial, "How a run goes"): `scripts/kit/trial-copy.mjs`, run for real,
// must leave out every file that holds the answer of a task.
const ROOT = path.join(import.meta.dirname, '../..');
const SCRIPT = path.join(ROOT, 'scripts/kit/trial-copy.mjs');
const read = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');

// Without the GIT_* of a calling hook, which would turn the git calls below onto this repository.
const env = {
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))),
  ...GIT_ENV,
};

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, {
    cwd,
    env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  });

const folders: string[] = [];
function temporary(): string {
  const folder = mkdtempSync(path.join(tmpdir(), 'trial-copy-'));
  folders.push(folder);
  return folder;
}
afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

const script = (cwd: string, args: string[], extra: Record<string, string> = {}) =>
  spawnSync(process.execPath, [SCRIPT, ...args], { cwd, env: { ...env, ...extra }, encoding: 'utf8' });

/** Makes a copy that has to succeed and returns its folder and what the script printed. */
function copyOf(repository: string, ...rest: string[]): { folder: string; printed: string } {
  const folder = path.join(temporary(), 'copy');
  const result = script(repository, [folder, ...rest]);
  expect([result.status, result.stderr]).toStrictEqual([0, '']);
  return { folder, printed: result.stdout };
}

/** One line per tracked file: mode, blob and path. */
const tree = (cwd: string, commit = 'HEAD') =>
  git(cwd, 'ls-tree', '-r', commit)
    .split('\n')
    .filter((line) => line !== '');
const file = (entry: string) => entry.slice(entry.indexOf('\t') + 1);
const files = (cwd: string) => tree(cwd).map(file);
const under = (name: string, roots: string[]) => roots.some((root) => name === root || name.startsWith(`${root}/`));

/** The specs of this repository that hold trials, plus `intake.md`, whose table holds them without naming the folder. */
function trialSpecs(): string[] {
  const args = [
    'grep',
    '-l',
    '-i',
    '-F',
    '--all-match',
    '-e',
    'plugins/evals/',
    '-e',
    'trial',
    'HEAD',
    '--',
    'docs/template/specs',
  ];
  const found = git(ROOT, ...args)
    .split('\n')
    .filter((line) => line !== '');
  return [...found.map((line) => line.slice('HEAD:'.length)), 'docs/template/specs/intake.md'];
}

function write(repository: string, name: string, text: string): void {
  mkdirSync(path.dirname(path.join(repository, name)), { recursive: true });
  writeFileSync(path.join(repository, name), text);
}

const TRIAL_SPEC = 'docs/template/specs/a.md';
const PLAIN_SPEC = 'docs/template/specs/b.md';
const TASKS = 'plugins/evals/x/tasks.md';
const NAMES_TRIALS = 'A trial has its tasks in plugins/evals/x.\n';

function repositoryWith(contents: Record<string, string>): string {
  const repository = temporary();
  git(repository, 'init', '-q');
  for (const [name, text] of Object.entries(contents)) write(repository, name, text);
  git(repository, 'add', '-A', '-f');
  git(repository, 'commit', '-q', '-m', 'first');
  return repository;
}

const fixture = () =>
  repositoryWith({
    'README.md': 'readme\n',
    'crlf.txt': 'one\r\n',
    '.gitattributes': '* text=auto eol=lf\n',
    '.gitignore': 'ignored.txt\n',
    'ignored.txt': 'tracked although ignored\n',
    [TASKS]: 'task\n',
    'plugins/evals/y/tasks.md': 'task\n',
    'docs/plans/p.md': 'plan\n',
    'docs/template/specs/intake.md': 'table\n',
    [TRIAL_SPEC]: NAMES_TRIALS,
    [PLAIN_SPEC]: 'Nothing of the kind.\n',
  });

/** A `PATH` on which `name` is a shell script with this body. */
function withProgram(name: string, body: string): string {
  const bin = temporary();
  writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}`);
  chmodSync(path.join(bin, name), 0o755);
  return `${bin}${path.delimiter}${process.env['PATH'] ?? ''}`;
}

/** A new folder name longer than the 512 bytes of one output line of the kit scripts. */
const longFolder = () => path.join(temporary(), 'a'.repeat(200), 'b'.repeat(200), 'c'.repeat(200));

/** The "How a run goes" section of the recipe; '' when the heading is gone. */
function section(): string {
  const text = read('docs/operations/behavior-baseline.md').split('\n## How a run goes\n')[1] ?? '';
  return text.split('\n## ')[0] ?? '';
}

/** The lines inside the fenced code blocks. */
function blockLines(text: string): string[] {
  const found: string[] = [];
  let open: string | null = null;
  for (const line of text.split('\n')) {
    if (open === null) open = FENCE.exec(line)?.[1] ?? null;
    else if (closingFence(line, open)) open = null;
    else found.push(line.trim());
  }
  return found;
}

function property(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null) return undefined;
  return Object.entries(value).find(([name]) => name === key)?.[1];
}

/** The network commands of the sandbox, as `skill-trial.test.ts` hands them to the role gate. */
function excludedCommands(): string[] {
  const settings: unknown = JSON.parse(read('.claude/settings.json'));
  const list = property(property(settings, 'sandbox'), 'excludedCommands');
  return Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string') : [];
}

const ctx = {
  root: '/repo',
  cwd: '/repo',
  config: loadConfig(read('.claude/gates.json'), null),
  read: () => null,
  committed: () => false,
  isDir: () => false,
  branch: 'feat/x',
  networkForms: excludedCommands(),
  mergeTrusted: true,
  kitTrusted: true,
  runnerTrusted: true,
};

const refusals = (command: string) => decide({ tool_name: 'Bash', tool_input: { command } }, ctx).deny;

const BY_HAND =
  /before the first run, check by hand that the start state shows the problem and that the run can reach what the task needs/i;

describe('trial copy', () => {
  test('the copy holds no task files, no plans and no spec that holds trials, among them `handoff`, `deliver`, `sharper-reviewer`, `app-extensions`, `build-skills` and `shared-agents`', () => {
    if (!inTemplate(ROOT)) return;
    const specs = trialSpecs();
    const named = ['handoff', 'deliver', 'sharper-reviewer', 'app-extensions', 'build-skills', 'shared-agents'];
    expect(specs).toEqual(expect.arrayContaining(named.map((name) => `docs/template/specs/${name}.md`)));
    const answers = ['plugins/evals', 'docs/plans', ...specs];
    const source = files(ROOT);
    expect(answers.filter((root) => !source.some((name) => under(name, [root])))).toStrictEqual([]);

    const { folder, printed } = copyOf(ROOT, 'HEAD');

    expect(files(folder).filter((name) => under(name, answers))).toStrictEqual([]);
    expect(answers.filter((root) => !printed.includes(root))).toStrictEqual([]);
  }, 60_000);

  test('the copy holds every other tracked file of that commit in one first commit, without a remote', () => {
    if (!inTemplate(ROOT)) return;
    const answers = ['plugins/evals', 'docs/plans', ...trialSpecs()];

    const { folder } = copyOf(ROOT, 'HEAD');

    expect(git(folder, 'rev-list', '--count', 'HEAD').trim()).toBe('1');
    expect(tree(folder)).toStrictEqual(tree(ROOT).filter((entry) => !under(file(entry), answers)));
    expect(git(folder, 'remote')).toBe('');
    expect(git(folder, 'status', '--porcelain')).toBe('');
  }, 60_000);

  test('the left-out specs follow from the given commit, not from the worktree', () => {
    if (!inTemplate(ROOT)) return;
    const repository = fixture();
    write(repository, PLAIN_SPEC, NAMES_TRIALS);
    git(repository, 'commit', '-q', '-a', '-m', 'b holds trials now');
    write(repository, TRIAL_SPEC, 'Edited, not committed.\n');
    write(repository, 'docs/template/specs/c.md', NAMES_TRIALS);

    const older = files(copyOf(repository, 'HEAD~1').folder);
    const newest = files(copyOf(repository, 'HEAD').folder);

    expect([older.includes(TRIAL_SPEC), older.includes(PLAIN_SPEC)]).toStrictEqual([false, true]);
    expect([newest.includes(TRIAL_SPEC), newest.includes(PLAIN_SPEC)]).toStrictEqual([false, false]);
  });

  test('the copy is made when the global git config asks for a signature that cannot be given', () => {
    if (!inTemplate(ROOT)) return;
    const repository = fixture();
    const config = path.join(temporary(), 'gitconfig');
    writeFileSync(
      config,
      '[user]\n\tname = t\n\temail = t@example.com\n[commit]\n\tgpgsign = true\n[gpg]\n\tprogram = false\n',
    );
    const signing = { GIT_CONFIG_GLOBAL: config };
    const unsigned = () =>
      execFileSync('git', ['commit', '--allow-empty', '-m', 'x'], {
        cwd: repository,
        env: { ...env, ...signing },
        stdio: 'pipe',
      });
    expect(unsigned).toThrow(/sign/);
    const folder = path.join(temporary(), 'copy');

    const result = script(repository, [folder, 'HEAD'], signing);

    expect([result.status, result.stderr]).toStrictEqual([0, '']);
    expect(git(folder, 'rev-list', '--count', 'HEAD').trim()).toBe('1');
  });

  test('a commit without task files or trial specs gives a full copy', () => {
    if (!inTemplate(ROOT)) return;
    const repository = repositoryWith({ 'README.md': 'readme\n', 'docs/template/specs/b.md': 'Nothing.\n' });

    const { folder } = copyOf(repository, 'HEAD');

    expect(tree(folder)).toStrictEqual(tree(repository));
  });

  test('a left-out file named with --keep is in the copy', () => {
    if (!inTemplate(ROOT)) return;
    const repository = fixture();

    const { folder, printed } = copyOf(repository, 'HEAD', '--keep', TASKS, '--keep', TRIAL_SPEC);

    const left = ['plugins/evals/y/tasks.md', 'docs/plans/p.md', 'docs/template/specs/intake.md'];
    expect(tree(folder)).toStrictEqual(tree(repository).filter((entry) => !left.includes(file(entry))));
    expect(printed).toContain(`\nkept:\n  ${TASKS}\n  ${TRIAL_SPEC}\n`);
  });

  test('a --keep name that is not left out is refused with exit code 1', () => {
    if (!inTemplate(ROOT)) return;
    const repository = fixture();

    for (const name of ['README.md', 'plugins/evals/x/none.md', 'plugins/evals']) {
      const folder = path.join(temporary(), 'copy');
      const result = script(repository, [folder, 'HEAD', '--keep', name]);

      expect([result.status, result.stderr]).toStrictEqual([1, `trial-copy: --keep ${name} is not a left-out file\n`]);
      expect(existsSync(folder)).toBe(false);
    }
  });

  test('an existing folder or one inside any git repository is refused with exit code 1 and stays as it was', () => {
    if (!inTemplate(ROOT)) return;
    const repository = fixture();
    const existing = temporary();
    writeFileSync(path.join(existing, 'mine.txt'), 'mine\n');

    const taken = script(repository, [existing, 'HEAD']);

    expect([taken.status, taken.stderr]).toStrictEqual([1, `trial-copy: ${existing} already exists\n`]);
    expect(readdirSync(existing)).toStrictEqual(['mine.txt']);
    for (const inside of ['copy', 'new/deeper', '.git/copy']) {
      const folder = path.join(repository, inside);
      const result = script(repository, [folder, 'HEAD']);

      expect([result.status, result.stderr]).toStrictEqual([1, `trial-copy: ${folder} is inside a git repository\n`]);
      expect(existsSync(folder)).toBe(false);
    }
    expect(git(repository, 'status', '--porcelain')).toBe('');
  });

  test('an unknown commit, also one that starts with a dash, is refused with exit code 1 and leaves no folder', () => {
    if (!inTemplate(ROOT)) return;
    const repository = fixture();

    for (const commit of ['none', '-h', '--all', '--keep']) {
      const folder = path.join(temporary(), 'copy');
      const result = script(repository, [folder, commit]);

      expect([result.status, result.stderr]).toStrictEqual([1, `trial-copy: unknown commit ${commit}\n`]);
      expect(existsSync(folder)).toBe(false);
    }
  });

  test('a copy that cannot be unpacked names the step, the error and its own unfinished folder', () => {
    if (!inTemplate(ROOT)) return;
    const repository = fixture();
    const path_ = withProgram('tar', 'echo "tar: no room left" >&2\nexit 2\n');
    const folder = path.join(temporary(), 'copy');

    const result = script(repository, [folder, 'HEAD'], { PATH: path_ });

    const line = `trial-copy: unpacking failed: tar: no room left; the unfinished copy is in ${folder}\n`;
    expect([result.status, result.stderr]).toStrictEqual([1, line]);
  });

  test('a copy that cannot be committed names the step, the error and its own unfinished folder', () => {
    if (!inTemplate(ROOT)) return;
    const repository = fixture();
    const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    const fails =
      'case " $* " in *" commit "*) echo "a warning" >&2; echo "fatal: no commit today" >&2; exit 128;; esac\n';
    const path_ = withProgram('git', `${fails}exec ${real} "$@"\n`);
    const folder = path.join(temporary(), 'copy');

    const result = script(repository, [folder, 'HEAD'], { PATH: path_ });

    const line = `trial-copy: committing failed: fatal: no commit today; the unfinished copy is in ${folder}\n`;
    expect([result.status, result.stderr]).toStrictEqual([1, line]);
  });

  test('with a long folder name every left-out and kept name is still printed', () => {
    if (!inTemplate(ROOT)) return;
    const repository = fixture();
    const folder = longFolder();

    const result = script(repository, [folder, 'HEAD', '--keep', TASKS]);

    expect([result.status, result.stderr]).toStrictEqual([0, '']);
    const left = ['plugins/evals', 'docs/plans', TRIAL_SPEC, 'docs/template/specs/intake.md'];
    const lines = [`trial-copy: ${folder} holds ${git(repository, 'rev-parse', 'HEAD').trim()}`, 'left out:'];
    expect(result.stdout).toBe([...lines, ...left.map((name) => `  ${name}`), 'kept:', `  ${TASKS}`, ''].join('\n'));
  });

  test('a failure with a long folder name still names the whole folder', () => {
    if (!inTemplate(ROOT)) return;
    const folder = longFolder();

    const result = script(fixture(), [folder, 'HEAD'], {
      PATH: withProgram('tar', 'echo "tar: broken" >&2\nexit 2\n'),
    });

    const line = `trial-copy: unpacking failed: tar: broken; the unfinished copy is in ${folder}\n`;
    expect([result.status, result.stderr]).toStrictEqual([1, line]);
  });

  test('a tar that fails without a word is named by the failed command', () => {
    if (!inTemplate(ROOT)) return;
    const folder = path.join(temporary(), 'copy');

    const result = script(fixture(), [folder, 'HEAD'], { PATH: withProgram('tar', 'exit 2\n') });

    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(
      /^trial-copy: unpacking failed: Command failed: tar -xf \S+ -C \S+; the unfinished copy is in /,
    );
  });

  test('a folder that cannot be made is named as a failed step', () => {
    if (!inTemplate(ROOT)) return;
    const taken = path.join(temporary(), 'file');
    writeFileSync(taken, 'x');

    const result = script(fixture(), [path.join(taken, 'copy'), 'HEAD']);

    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/^trial-copy: making the folder failed: ENOTDIR: /);
  });

  test('a commit that cannot be listed is named as a failed step and leaves no folder', () => {
    if (!inTemplate(ROOT)) return;
    const repository = fixture();
    const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    const fails = 'case " $* " in *" ls-tree "*) echo "fatal: no list today" >&2; exit 128;; esac\n';
    const folder = path.join(temporary(), 'copy');

    const result = script(repository, [folder, 'HEAD'], { PATH: withProgram('git', `${fails}exec ${real} "$@"\n`) });

    const line = 'trial-copy: listing the left-out files failed: fatal: no list today\n';
    expect([result.status, result.stderr]).toStrictEqual([1, line]);
    expect(existsSync(folder)).toBe(false);
  });

  test('outside a repository the script names the step and the error of git', () => {
    if (!inTemplate(ROOT)) return;
    const folder = path.join(temporary(), 'copy');

    const result = script(temporary(), [folder, 'HEAD']);

    const line =
      'trial-copy: reading the repository failed: fatal: not a git repository (or any of the parent directories): .git\n';
    expect([result.status, result.stderr]).toStrictEqual([1, line]);
    expect(existsSync(folder)).toBe(false);
  });

  test('the copy ignores a replace ref and the GIT_* variables of the caller', () => {
    if (!inTemplate(ROOT)) return;
    const repository = fixture();
    const original = tree(repository);
    write(repository, 'README.md', 'replaced\n');
    git(repository, 'commit', '-q', '-a', '-m', 'other');
    git(repository, 'replace', 'HEAD~1', 'HEAD');
    const folder = path.join(temporary(), 'copy');

    const result = script(repository, [folder, 'HEAD~1', '--keep', TASKS], { GIT_DIR: path.join(folder, 'none') });

    expect([result.status, result.stderr]).toStrictEqual([0, '']);
    expect(tree(folder).filter((entry) => file(entry) === 'README.md')).toStrictEqual(
      original.filter((entry) => file(entry) === 'README.md'),
    );
  });

  test('the recipe names the command, and the role gate allows it', () => {
    if (!inTemplate(ROOT)) return;
    expect(refusals('git push -u origin HEAD')).not.toStrictEqual([]);
    const command = 'node scripts/kit/trial-copy.mjs <copy> <commit>';

    expect(blockLines(section())).toContain(command);
    const filled = command.replace('<copy>', '/tmp/run/copy').replace('<commit>', 'HEAD');
    expect(refusals(filled)).toStrictEqual([]);
    expect(refusals(`${filled} --keep plugins/evals/debug/tasks.md`)).toStrictEqual([]);
  });

  test('the recipe asks, before the first run, for a check by hand that the start state shows the problem and that the run can reach what the task needs', () => {
    if (!inTemplate(ROOT)) return;
    const asked =
      'Before the first run, check by hand that the start state shows the problem and that the run can reach what the task needs.';
    const turned = asked.replace('Before', 'After');
    expect([asked, turned].filter((sentence) => BY_HAND.test(sentence))).toStrictEqual([asked]);

    expect(section().replaceAll(/\s+/g, ' ')).toMatch(BY_HAND);
  });
});
