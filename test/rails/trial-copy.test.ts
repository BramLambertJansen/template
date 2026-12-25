import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { HEK, sluitHek } from '../../scripts/kit/markdown.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { GIT_ENV } from '../support/git-env';

// The copy a skill trial runs on (spec skill-trial, "How a run goes"): the commands of the recipe, run for real
// on this repository, must leave out every file that holds the answer of a task.
const ROOT = path.join(import.meta.dirname, '../..');
const read = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');

/** The "How a run goes" section of the recipe; '' when the heading is gone. */
function section(): string {
  const text = read('docs/operations/gedragsbaseline.md').split('\n## How a run goes\n')[1] ?? '';
  return text.split('\n## ')[0] ?? '';
}

/** The lines of the fenced `sh` block that holds `git archive`. */
function copyCommands(text: string): string[] {
  const blocks: string[][] = [];
  let open: string | null = null;
  let lines: string[] | null = null;
  for (const line of text.split('\n')) {
    if (open === null) {
      open = HEK.exec(line)?.[1] ?? null;
      lines = open !== null && line.trim() === `${open}sh` ? [] : null;
      if (lines) blocks.push(lines);
    } else if (sluitHek(line, open)) open = null;
    else lines?.push(line.trim());
  }
  return blocks.find((block) => block.some((line) => line.startsWith('git archive '))) ?? [];
}

const fill = (line: string, folder: string) =>
  line.replaceAll('<copy>', `${folder}/copy`).replaceAll('<tar>', `${folder}/copy.tar`).replaceAll('<commit>', 'HEAD');

/** The words of a command, without a shell. */
const words = (line: string) =>
  Array.from(line.matchAll(/'([^']*)'|"([^"]*)"|([^\s'"]+)/g), (m) => m[1] ?? m[2] ?? m[3] ?? '');

// Without the GIT_* of a calling hook, which would turn `git init <copy>` onto this repository.
const env = {
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))),
  ...GIT_ENV,
};

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

/** One line per tracked file of `HEAD`: mode, blob and path. */
const tree = (cwd: string) =>
  git(cwd, 'ls-tree', '-r', 'HEAD')
    .split('\n')
    .filter((line) => line !== '');
const file = (entry: string) => entry.slice(entry.indexOf('\t') + 1);
const under = (name: string, roots: string[]) => roots.some((root) => name === root || name.startsWith(`${root}/`));

/** The specs that hold trials, plus `intake.md`, whose table holds them without naming the folder. */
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
  return [...found.map((line) => line.slice('HEAD:'.length)), 'docs/template/specs/intake.md'].sort();
}

const answers = () => ['plugins/evals', 'docs/plans', ...trialSpecs()];

const folders: string[] = [];
let made: string | undefined;

/** Runs the copy commands of the recipe once and returns the copy. */
function copy(): string {
  if (made) return made;
  const commands = copyCommands(section());
  expect(commands).not.toStrictEqual([]);
  const folder = mkdtempSync(path.join(tmpdir(), 'trial-copy-'));
  folders.push(folder);
  for (const line of commands) {
    // A line that names neither would act on this repository.
    expect(line).toMatch(/<(copy|tar)>/);
    const [program = '', ...args] = words(fill(line, folder));
    expect(['env', 'git', 'mkdir', 'tar']).toContain(program);
    execFileSync(program, args, { cwd: ROOT, env });
  }
  made = `${folder}/copy`;
  return made;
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
  netwerkvormen: excludedCommands(),
  mergeTrusted: true,
  kitTrusted: true,
  runnerTrusted: true,
};

const refusals = (command: string) => decide({ tool_name: 'Bash', tool_input: { command } }, ctx).deny;

const BY_HAND =
  /before the first run, check by hand that the start state shows the problem and that the run can reach what the task needs/i;

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

describe('trial copy', () => {
  test('the copy commands of the recipe give a copy without the task files, the plans and every spec that holds trials, among them `handoff`, `deliver`, `sharper-reviewer`, `app-extensions`, `build-skills` and `shared-agents`', () => {
    if (!inTemplate(ROOT)) return;
    const specs = trialSpecs();
    const named = ['handoff', 'deliver', 'sharper-reviewer', 'app-extensions', 'build-skills', 'shared-agents'];
    expect(specs).toEqual(expect.arrayContaining(named.map((name) => `docs/template/specs/${name}.md`)));
    const source = tree(ROOT).map(file);
    const gone = answers();
    expect(gone.filter((root) => !source.some((name) => under(name, [root])))).toStrictEqual([]);

    const left = copyCommands(section())
      .flatMap(words)
      .filter((word) => word.startsWith(':(exclude)'))
      .map((word) => word.slice(':(exclude)'.length));

    expect(left.sort()).toStrictEqual([...gone].sort());
    expect(
      tree(copy())
        .map(file)
        .filter((name) => under(name, gone)),
    ).toStrictEqual([]);
    expect(git(copy(), 'remote')).toBe('');
  }, 60_000);

  test('that copy holds every other tracked file in its first commit', () => {
    if (!inTemplate(ROOT)) return;

    const folder = copy();
    const gone = answers();

    expect(git(folder, 'rev-list', '--count', 'HEAD').trim()).toBe('1');
    expect(tree(folder)).toStrictEqual(tree(ROOT).filter((entry) => !under(file(entry), gone)));
  }, 60_000);

  test('the role gate allows each copy command of the recipe', () => {
    if (!inTemplate(ROOT)) return;
    expect(refusals('git push -u origin HEAD')).not.toStrictEqual([]);

    const commands = copyCommands(section()).map((line) => fill(line, '/tmp/run'));

    expect(commands).not.toStrictEqual([]);
    expect(commands.map((command) => [command, refusals(command)])).toStrictEqual(
      commands.map((command) => [command, []]),
    );
  });

  test('the recipe asks, before the first run, for a check by hand that the start state shows the problem and that the run can reach what it needs', () => {
    if (!inTemplate(ROOT)) return;
    const asked =
      'Before the first run, check by hand that the start state shows the problem and that the run can reach what the task needs.';
    const turned = asked.replace('Before', 'After');
    expect([asked, turned].filter((sentence) => BY_HAND.test(sentence))).toStrictEqual([asked]);

    expect(section().replaceAll(/\s+/g, ' ')).toMatch(BY_HAND);
  });
});
