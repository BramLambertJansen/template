// english-conversion-contract/AC-7: each old flag and subcommand of the frozen list (`CLI_WORDS`), also as
// `--flag=value`, gives an error that names the word, before the script writes, starts or fetches something. The
// scripts run from a copy of this worktree with its own HOME; `gh`, `docker`, `pnpm` and the like are stubs that only
// record, and `git` records every call that reaches a remote.
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import { GIT_ENV } from '../support/git-env.ts';
import { CLI_WORDS, type FlagRow } from '../support/retired-words.ts';

const ROOT = path.join(import.meta.dirname, '../..');
const STUBS = ['gh', 'docker', 'pnpm', 'bwrap', 'curl', 'mise', 'npx', 'corepack'];

/** The words in front of the old word, per script, so that the script gets far enough to judge it. */
const BEFORE: Readonly<Record<string, readonly string[]>> = {
  'scripts/runner.sh': ['db'],
  'scripts/kit/facts.mjs': ['gates'],
  'scripts/kit/pr-verify.mjs': ['1'],
  'scripts/kit/new-resource.mjs': ['thing'],
  'scripts/kit/measure-design.mjs': ['nothing.html'],
  'scripts/kit/template-release.mjs': ['1.2.3'],
  'scripts/github-ruleset.sh': ['owner/repo'],
};
const AFTER: Readonly<Record<string, readonly string[]>> = {
  '--streng': ['--worktree', '.', '--', 'true'],
  '--werkmap': ['--', 'true'],
};

interface Call {
  readonly script: string;
  readonly old: string;
  readonly kind: FlagRow['kind'];
  readonly argv: readonly string[];
}

/** The forms in which one row of the list is typed. */
function calls({ script, old, kind }: FlagRow): Call[] {
  const before = BEFORE[script] ?? [];
  const after = AFTER[old] ?? [];
  const forms: (readonly string[])[] = {
    flag: [
      [...before, old, 'x', ...after],
      [...before, `${old}=x`, ...after],
    ],
    boolean: [
      [...before, old, ...after],
      [...before, `${old}=1`, ...after],
    ],
    subcommand: [[old, 'x']],
    value: [['--mode', old], [`--mode=${old}`]],
  }[kind];
  return forms.map((argv) => ({ script, old, kind, argv }));
}

const CALLS = CLI_WORDS.flatMap(calls);

let copy = '';
let box = '';

function git(...args: string[]): string {
  const env = { ...process.env, ...GIT_ENV };
  const result = spawnSync('git', args, { cwd: copy, encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout;
}

function copyTree(): void {
  const listed = spawnSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  for (const file of listed.stdout.split('\0').filter((name) => name !== '')) {
    const from = path.join(ROOT, file);
    const stat = lstatSync(from, { throwIfNoEntry: false });
    if (stat === undefined || !stat.isFile()) continue;
    mkdirSync(path.dirname(path.join(copy, file)), { recursive: true });
    copyFileSync(from, path.join(copy, file));
  }
}

function writeStubs(): void {
  mkdirSync(path.join(box, 'bin'), { recursive: true });
  const log = path.join(box, 'started.log');
  writeFileSync(log, '');
  const stub = (name: string, body: string): void => {
    writeFileSync(path.join(box, 'bin', name), `#!/bin/sh\n${body}\n`);
    chmodSync(path.join(box, 'bin', name), 0o755);
  };
  for (const name of STUBS) stub(name, `echo "${name} $*" >> '${log}'\nexit 1`);
  const real = (process.env['PATH'] ?? '')
    .split(path.delimiter)
    .map((dir) => path.join(dir, 'git'))
    .find((file) => lstatSync(file, { throwIfNoEntry: false }) !== undefined);
  if (real === undefined) throw new Error('git is not on PATH');
  const remote = 'fetch|push|pull|clone|ls-remote';
  stub('git', `for a in "$@"; do case "$a" in ${remote}) echo "git $*" >> '${log}';; esac; done\nexec '${real}' "$@"`);
}

beforeAll(() => {
  box = realpathSync(mkdtempSync(path.join(tmpdir(), 'retired-flags-')));
  copy = path.join(box, 'copy');
  mkdirSync(path.join(box, 'home'), { recursive: true });
  mkdirSync(path.join(box, 'tmp'), { recursive: true });
  mkdirSync(copy);
  copyTree();
  symlinkSync(path.join(ROOT, 'node_modules'), path.join(copy, 'node_modules'));
  git('init', '-q', '-b', 'main');
  writeFileSync(path.join(copy, '.git/info/exclude'), 'node_modules\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'copy of the worktree');
  writeStubs();
});

afterEach(() => {
  writeFileSync(path.join(box, 'started.log'), '');
  git('reset', '-q', '--hard');
  git('clean', '-q', '-fdx', '-e', 'node_modules');
  for (const dir of ['home', 'tmp']) {
    rmSync(path.join(box, dir), { recursive: true, force: true });
    mkdirSync(path.join(box, dir));
  }
});

afterAll(() => {
  rmSync(box, { recursive: true, force: true });
});

function run({ script, argv }: Call): { status: number | null; output: string } {
  const interpreter = script.endsWith('.sh') ? 'bash' : process.execPath;
  const result = spawnSync(interpreter, [path.join(copy, script), ...argv], {
    cwd: copy,
    encoding: 'utf8',
    input: '',
    timeout: 30_000,
    env: {
      ...GIT_ENV,
      PATH: [path.join(box, 'bin'), path.dirname(process.execPath), '/usr/bin', '/bin'].join(path.delimiter),
      HOME: path.join(box, 'home'),
      TMPDIR: path.join(box, 'tmp'),
    },
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

// The log starts empty before each case (`afterEach`, `writeStubs`), so it is read without a check first.
const started = (): string => readFileSync(path.join(box, 'started.log'), 'utf8');

/** What the script wrote: in the tree, also on an ignored path, and in its home and temporary directory. */
const written = (): string[] => [
  ...git('status', '--porcelain', '--ignored')
    .split('\n')
    .filter((line) => line !== '' && !line.endsWith(' node_modules')),
  ...['home', 'tmp'].flatMap((dir) => readdirSync(path.join(box, dir)).map((name) => `${dir}/${name}`)),
];

function expected({ script, old, kind }: Call): RegExp {
  if (kind === 'value') return new RegExp(`(?<![\\w-])${old}(?![\\w-])`);
  const name = path.basename(script).replace(/\.(?:mjs|sh)$/, '');
  const noun = kind === 'subcommand' ? 'subcommand' : 'flag';
  return new RegExp(`${name}(?:\\.(?:mjs|sh))?: unknown ${noun} ${old}(?![\\w-])`);
}

describe('english-conversion-contract/AC-7: the frozen list', () => {
  test('english-conversion-contract/AC-7: every row has a script in the tree and at least one form', () => {
    expect(CLI_WORDS).toHaveLength(42);
    expect(CALLS.length).toBeGreaterThan(CLI_WORDS.length);
    const missing = CLI_WORDS.filter(
      ({ script }) => lstatSync(path.join(copy, script), { throwIfNoEntry: false }) === undefined,
    );
    expect(missing).toStrictEqual([]);
  });
});

describe('english-conversion-contract/AC-7: an old flag or subcommand is an error that names it', () => {
  test.each(CALLS)('english-conversion-contract/AC-7: $script $argv refuses $old', (call) => {
    const ran = run(call);
    expect(ran.output.slice(0, 2000), `old word ${call.old} of ${call.script}`).toMatch(expected(call));
    expect(
      call.kind === 'value' ? ran.status !== 0 : [1, 2].includes(ran.status ?? -1),
      `exit ${String(ran.status)}`,
    ).toBe(true);
    expect(started(), `${call.script} started or fetched something for ${call.old}`).toBe('');
    expect(written(), `${call.script} wrote for ${call.old}`).toStrictEqual([]);
  });
});
