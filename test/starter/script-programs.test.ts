import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { originRepository, programEnv } from '../../starter/scripts/kit/pr-merge.mjs';

// Spec kit-script-input (docs/template/specs/kit-script-input.md), AC-1 to AC-11 and AC-29: which `gh` and `git` the
// starter scripts start, with which GH_HOST, and which origins count. The programs here are stand-ins that only write down
// their arguments and give fixed answers; nothing reaches GitHub.

const STARTER = path.resolve(import.meta.dirname, '../../starter');
const PR_MERGE = path.join(STARTER, 'scripts/kit/pr-merge.mjs');
const OTHER_HOST = 'ghe.example.test';
const ORIGIN = 'git@github.com:acme/app.git';
const MAIN = 'a'.repeat(40);
const RUN = { timeout: 60_000 };

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function temporary(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'script-programs-'));
  dirs.push(dir);
  return dir;
}

describe('programEnv', () => {
  test('kit-script-input/AC-1: keeps only the ordinary absolute entries in their order, and the other variables', () => {
    const ordinary = ['/usr/local/bin', '/p/node_modules/.binaries', '/p/my_node_modules/.bin', '/usr/bin/', '/o//bin'];
    const PATH = [
      '/p/node_modules/.bin',
      ordinary[0],
      '',
      '/p/node_modules/.bin/',
      ordinary[1],
      '.',
      '/p/node_modules/.bin/.',
      ordinary[2],
      'relative/bin',
      '/p//node_modules//.bin',
      ordinary[3],
      'node_modules/.bin',
      '/p/node_modules/x/../.bin',
      ordinary[4],
      '',
    ].join(':');
    const env = { PATH, HOME: '/home/someone', GH_HOST: 'github.com', GH_TOKEN: 'token' };

    expect(programEnv(env)).toStrictEqual({
      PATH: ordinary.join(':'),
      HOME: '/home/someone',
      GH_HOST: 'github.com',
      GH_TOKEN: 'token',
    });
    expect(env).toStrictEqual({ PATH, HOME: '/home/someone', GH_HOST: 'github.com', GH_TOKEN: 'token' });
  });

  test.each([
    { which: 'an empty PATH', PATH: '' },
    { which: 'only empty, relative and node_modules entries', PATH: ':.:bin:/p/node_modules/.bin:' },
  ])('kit-script-input/AC-2: no key PATH when no entry is left: $which', ({ PATH }) => {
    expect(Object.keys(programEnv({ PATH, HOME: '/h' }))).not.toContain('PATH');
  });

  test('kit-script-input/AC-2: no key PATH when there is no PATH', () => {
    expect(Object.keys(programEnv({ HOME: '/h' }))).not.toContain('PATH');
  });

  test('kit-script-input/AC-3: GH_HOST with another host becomes github.com', () => {
    expect(programEnv({ GH_HOST: OTHER_HOST })['GH_HOST']).toBe('github.com');
  });

  test('kit-script-input/AC-3: without GH_HOST it is github.com', () => {
    expect(programEnv({ HOME: '/h' })['GH_HOST']).toBe('github.com');
  });
});

describe('originRepository', () => {
  test.each([
    'git@github.com:acme/app',
    'git@github.com:acme/app.git',
    'https://github.com/acme/app',
    'https://github.com/acme/app.git',
    'ssh://git@github.com/acme/app',
    'ssh://git@github.com/acme/app.git',
    'https://someone@github.com/acme/app',
    'https://someone@github.com/acme/app.git',
    'https://someone:@github.com/acme/app',
    `https://someone:${'x'.repeat(8)}@github.com/acme/app`,
    'ssh://github.com/acme/app',
  ])('kit-script-input/AC-9: %s gives acme/app', (url) => {
    expect(originRepository(url)).toBe('acme/app');
  });

  test.each(['git@github.com:My-org_1/app.web_2-x.git', 'https://github.com/My-org_1/app.web_2-x'])(
    'kit-script-input/AC-9: %s keeps every allowed character',
    (url) => {
      expect(originRepository(url)).toBe('My-org_1/app.web_2-x');
    },
  );

  test('kit-script-input/AC-9: only .git at the end is taken off, not a name that ends in git', () => {
    expect(originRepository('git@github.com:acme/widgit')).toBe('acme/widgit');
    expect(originRepository('https://github.com/acme/widgit')).toBe('acme/widgit');
  });

  test.each([
    { which: 'the host www.github.com', url: 'https://www.github.com/acme/app' },
    { which: 'a host that starts with github.com', url: 'https://github.com.example.test/acme/app' },
    { which: 'a host that ends with github.com', url: 'https://notgithub.com/acme/app' },
    { which: 'a host that starts with github.com, short form', url: 'git@github.com.example.test:acme/app' },
    { which: 'a host that ends with github.com, short form', url: 'git@notgithub.com:acme/app' },
    { which: 'another host', url: 'ssh://git@gitlab.com/acme/app' },
    { which: 'github.com in the path of another host', url: 'https://example.test/github.com/acme/app' },
    { which: 'github.com in the path, short form', url: 'git@example.test:github.com/acme/app' },
    { which: 'github.com and a colon in the path', url: 'https://example.test/github.com:acme/app' },
    { which: 'github.com as the user name of another host', url: 'https://github.com@example.test/acme/app' },
    { which: 'the short form without a user', url: 'github.com:acme/app' },
    { which: 'another user in the short form', url: 'someone@github.com:acme/app' },
    { which: 'the protocol http', url: 'http://github.com/acme/app' },
    { which: 'the protocol git', url: 'git://github.com/acme/app' },
    { which: 'the protocol file', url: 'file://github.com/acme/app' },
    { which: 'an absolute local path', url: '/srv/git/acme/app.git' },
    { which: 'a relative local path', url: '../acme/app' },
    { which: 'an empty text', url: '' },
    { which: 'one part, short form', url: 'git@github.com:acme' },
    { which: 'three parts, short form', url: 'git@github.com:acme/app/more' },
    { which: 'one part', url: 'https://github.com/acme' },
    { which: 'three parts', url: 'https://github.com/group/acme/app' },
    { which: 'a dot in the owner', url: 'git@github.com:ac.me/app' },
    { which: 'a dot in the owner of a URL', url: 'https://github.com/ac.me/app' },
    { which: 'a space', url: 'git@github.com:acme/ap p' },
    { which: 'a percent sign', url: 'https://github.com/acme/a%70p' },
    { which: 'a line break at the end', url: 'git@github.com:acme/app\n' },
    { which: 'a line break at the end of a URL', url: 'https://github.com/acme/app\n' },
    { which: 'a line break inside a URL', url: 'https://github.com/ac\nme/app' },
    { which: 'a tab inside a URL', url: 'https://github.com/ac\tme/app' },
    { which: 'the short form in the path of another host', url: 'https://example.test/git@github.com:acme/app' },
    { which: 'another character for the dot in the host, short form', url: 'git@githubxcom:acme/app' },
    { which: 'another character for the dot in the host', url: 'https://githubxcom/acme/app' },
    { which: 'a port', url: 'https://github.com:8443/acme/app' },
    { which: 'a query', url: 'https://github.com/acme/app?x=1' },
    { which: 'a fragment', url: 'https://github.com/acme/app#x' },
    { which: 'a URL without slashes after the protocol', url: 'https:github.com/acme/app' },
    { which: 'a URL with backslashes', url: 'https:\\\\github.com\\acme\\app' },
    { which: 'a path that goes up', url: 'https://github.com/x/../acme/app' },
    { which: 'the repository ..', url: 'git@github.com:acme/..' },
    { which: 'the repository . in a URL', url: 'https://github.com/acme/.' },
  ])('kit-script-input/AC-10: null for $which', ({ url }) => {
    expect(originRepository(url)).toBeNull();
  });
});

const callSchema = z.object({ who: z.string(), args: z.array(z.string()), host: z.string().nullable() });
type Call = z.infer<typeof callSchema>;
/** Where a stand-in writes, and under which name. */
interface Trace {
  log: string;
  who: string;
}

/** A stand-in program: it writes down who it is, its arguments and GH_HOST, then does `body`. */
function program(file: string, { log, who }: Trace, body: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  const record = `{ who: ${JSON.stringify(who)}, args, host: process.env.GH_HOST ?? null }`;
  const text = [
    `#!${process.execPath}`,
    "const fs = require('node:fs');",
    'const args = process.argv.slice(2);',
    `fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(${record}) + '\\n');`,
    body,
  ].join('\n');
  writeFileSync(file, `${text}\n`, { mode: 0o755 });
}

/** A `gh` that answers from `answers`, by the endpoint without its query. */
function fakeGh(file: string, trace: Trace, answers: string): void {
  const body = [
    "if (args.includes('--input')) fs.readFileSync(0);",
    "if (args.includes('--paginate')) process.stdout.write('12\\n');",
    "else if (args[1] === '-X') process.stdout.write('{}');",
    `else process.stdout.write(JSON.stringify(JSON.parse(fs.readFileSync(${JSON.stringify(answers)}, 'utf8'))[args[1].split('?')[0]]));`,
  ].join('\n');
  program(file, trace, body);
}

function calls(log: string): Call[] {
  if (!existsSync(log)) return [];
  return readFileSync(log, 'utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => callSchema.parse(JSON.parse(line)));
}

/** A folder with the real `git` only, so no `gh` of the machine stands on a PATH of these tests. */
function ordinaryFolder(root: string): string {
  const folder = path.join(root, 'ordinary');
  mkdirSync(folder);
  const exec = execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim();
  symlinkSync(path.join(exec, 'git'), path.join(folder, 'git'));
  return folder;
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

/** What GitHub says about a PR that may be merged: pull request 7 of acme/app at `head`. */
function mergeable(head: string): Record<string, unknown> {
  const repo = 'repos/acme/app';
  return {
    [`${repo}/branches/main`]: { commit: { sha: MAIN } },
    [`${repo}/pulls/7`]: {
      state: 'open',
      draft: false,
      base: { ref: 'main' },
      head: { ref: 'feature', sha: head, repo: { full_name: 'acme/app' } },
      mergeable_state: 'clean',
      changed_files: 1,
    },
    [`${repo}/rules/branches/main`]: [
      { type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'lint' }] } },
    ],
    [`${repo}/commits/${head}/check-runs`]: {
      check_runs: [{ name: 'lint', id: 1, app: { id: 15368 }, status: 'completed', conclusion: 'success' }],
    },
    [`${repo}/contents/.github/CODEOWNERS`]: { content: Buffer.from('/db/ @owner\n').toString('base64') },
    [`${repo}/contents/.kit/owned.json`]: {
      content: Buffer.from('{"kitFiles":{"eslint.config.js":"sha256:0"}}').toString('base64'),
    },
    [`${repo}/pulls/7/files`]: [{ filename: 'src/a.ts', status: 'modified' }],
  };
}

interface App {
  root: string;
  ordinary: string;
  head: string;
  log: string;
  answers: string;
}

/** A repository with one commit and this origin, beside a folder of ordinary programs without a `gh`. */
function app(origin = ORIGIN): App {
  const dir = temporary();
  const root = path.join(dir, 'repo');
  mkdirSync(root);
  git(root, 'init', '-q', '-b', 'feature');
  git(root, 'commit', '-q', '--allow-empty', '-m', 'work');
  git(root, 'remote', 'add', 'origin', origin);
  const head = git(root, 'rev-parse', 'HEAD');
  const answers = path.join(dir, 'answers.json');
  writeFileSync(answers, JSON.stringify(mergeable(head)));
  return { root, ordinary: ordinaryFolder(dir), head, log: path.join(dir, 'calls.log'), answers };
}

/** Runs a script with only these PATH entries and a GH_HOST of another host. */
function run(setup: App, args: string[], entries: string[]) {
  const result = spawnSync(process.execPath, args, {
    cwd: setup.root,
    encoding: 'utf8',
    timeout: 30_000,
    env: {
      PATH: entries.join(':'),
      HOME: path.dirname(setup.root),
      GH_HOST: OTHER_HOST,
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_NOSYSTEM: '1',
    },
  });
  return { status: result.status, stderr: result.stderr };
}

const land = (setup: App, entries: string[]) => run(setup, [PR_MERGE, '7'], entries);

/** The reads of one judgement of PR 7, sorted: the pull request is read twice. */
const reads = (head: string) =>
  [
    'repos/acme/app/branches/main',
    'repos/acme/app/pulls/7',
    'repos/acme/app/pulls/7',
    'repos/acme/app/rules/branches/main?per_page=100&page=1',
    `repos/acme/app/commits/${head}/check-runs?per_page=100&page=1`,
    `repos/acme/app/contents/.github/CODEOWNERS?ref=${MAIN}`,
    `repos/acme/app/contents/.kit/owned.json?ref=${MAIN}`,
    'repos/acme/app/pulls/7/files?per_page=100&page=1',
  ].toSorted();

const isMerge = ({ args }: Call) => args.includes('PUT');
const readsOf = (all: Call[]) => all.filter((call) => !isMerge(call));
const endpoints = (all: Call[]) => readsOf(all).map(({ args }) => args[1] ?? '');

const mergeCall = (head: string) => [
  'api',
  '-X',
  'PUT',
  'repos/acme/app/pulls/7/merge',
  '-f',
  'merge_method=squash',
  '-f',
  `sha=${head}`,
];

describe('the landing script with a gh in node_modules/.bin first on PATH', () => {
  let setup: App;
  let status: number | null = null;
  let stderr = '';
  beforeAll(() => {
    setup = app();
    const bin = path.join(setup.root, 'node_modules/.bin');
    fakeGh(path.join(bin, 'gh'), { log: setup.log, who: 'node_modules' }, setup.answers);
    fakeGh(path.join(setup.ordinary, 'gh'), { log: setup.log, who: 'ordinary' }, setup.answers);
    ({ status, stderr } = land(setup, [bin, setup.ordinary]));
  }, RUN.timeout);

  test('kit-script-input/AC-4: the ordinary gh answers every read with GH_HOST github.com, the other never starts', () => {
    const all = calls(setup.log);
    expect(all.filter(({ who }) => who !== 'ordinary')).toStrictEqual([]);
    expect({ status, stderr }).toStrictEqual({ status: 0, stderr: '' });
    expect(endpoints(all).toSorted()).toStrictEqual(reads(setup.head));
    expect([...new Set(readsOf(all).map(({ host }) => host))]).toStrictEqual(['github.com']);
  });

  test('kit-script-input/AC-5: the merge call reaches the ordinary gh once, with GH_HOST github.com', () => {
    expect(calls(setup.log).filter(isMerge)).toStrictEqual([
      { who: 'ordinary', args: mergeCall(setup.head), host: 'github.com' },
    ]);
  });
});

test('kit-script-input/AC-6: an empty or relative PATH entry starts no gh from the working directory', RUN, () => {
  const setup = app();
  fakeGh(path.join(setup.root, 'gh'), { log: setup.log, who: 'working directory' }, setup.answers);
  fakeGh(path.join(setup.root, 'relbin/gh'), { log: setup.log, who: 'relative folder' }, setup.answers);
  fakeGh(path.join(setup.ordinary, 'gh'), { log: setup.log, who: 'ordinary' }, setup.answers);

  const result = land(setup, ['', 'relbin', setup.ordinary]);

  const all = calls(setup.log);
  expect(all.filter(({ who }) => who !== 'ordinary')).toStrictEqual([]);
  expect(result).toStrictEqual({ status: 0, stderr: '' });
  expect(endpoints(all).toSorted()).toStrictEqual(reads(setup.head));
  expect(all.filter(isMerge).map(({ args }) => args)).toStrictEqual([mergeCall(setup.head)]);
});

test(
  'kit-script-input/AC-7: a git in node_modules/.bin never starts, and origin and HEAD are of the repository',
  RUN,
  () => {
    const setup = app();
    const bin = path.join(setup.root, 'node_modules/.bin');
    const gitLog = `${setup.log}.git`;
    const lie = `process.stdout.write(args[0] === 'remote' ? 'git@github.com:other/repo.git' : '${'c'.repeat(40)}');`;
    program(path.join(bin, 'git'), { log: gitLog, who: 'node_modules git' }, lie);
    fakeGh(path.join(setup.ordinary, 'gh'), { log: setup.log, who: 'ordinary' }, setup.answers);

    const result = land(setup, [bin, setup.ordinary]);

    expect(calls(gitLog)).toStrictEqual([]);
    expect(result).toStrictEqual({ status: 0, stderr: '' });
    expect(endpoints(calls(setup.log)).toSorted()).toStrictEqual(reads(setup.head));
  },
);

/** The ruleset script, the landing script and ruleset.json in the folders an app has them in. */
function placeRuleset(root: string): string {
  const places = [
    ['scripts/kit/pr-merge.mjs', 'scripts/kit/pr-merge.mjs'],
    ['scripts/github-ruleset.mjs', 'scripts/github-ruleset.mjs'],
    ['github/ruleset.json', '.github/ruleset.json'],
  ] as const;
  for (const [from, to] of places) cpSync(path.join(STARTER, from), path.join(root, to));
  return path.join(root, 'scripts/github-ruleset.mjs');
}

test('kit-script-input/AC-8: the ruleset script starts only the ordinary gh, with GH_HOST github.com', RUN, () => {
  const setup = app();
  const bin = path.join(setup.root, 'node_modules/.bin');
  fakeGh(path.join(bin, 'gh'), { log: setup.log, who: 'node_modules' }, setup.answers);
  fakeGh(path.join(setup.ordinary, 'gh'), { log: setup.log, who: 'ordinary' }, setup.answers);

  const result = run(setup, [placeRuleset(setup.root), 'acme/app'], [bin, setup.ordinary]);

  const search = ['api', '--paginate', 'repos/acme/app/rulesets', '--jq', '.[] | select(.name == "main") | .id'];
  const write = ['api', '-X', 'PUT', 'repos/acme/app/rulesets/12', '--input', '-'];
  expect(calls(setup.log)).toStrictEqual([
    { who: 'ordinary', args: search, host: 'github.com' },
    { who: 'ordinary', args: write, host: 'github.com' },
  ]);
  expect(result).toStrictEqual({ status: 0, stderr: '' });
});

test.each([
  'https://notgithub.com/acme/app.git',
  'https://example.test/github.com/acme/app',
  'http://github.com/acme/app',
  'github.com:acme/app',
])('kit-script-input/AC-11: the landing script refuses the origin %s and starts no gh', RUN, (origin) => {
  const setup = app(origin);
  fakeGh(path.join(setup.ordinary, 'gh'), { log: setup.log, who: 'ordinary' }, setup.answers);

  const result = land(setup, [setup.ordinary]);

  expect(calls(setup.log)).toStrictEqual([]);
  expect(result).toStrictEqual({ status: 1, stderr: 'origin is not a GitHub repository\n' });
});

test(
  'kit-script-input/AC-29: with a gh only in node_modules/.bin the landing script refuses and starts none',
  RUN,
  () => {
    const setup = app();
    const bin = path.join(setup.root, 'node_modules/.bin');
    fakeGh(path.join(bin, 'gh'), { log: setup.log, who: 'node_modules' }, setup.answers);

    const result = land(setup, [bin, setup.ordinary]);

    expect(calls(setup.log)).toStrictEqual([]);
    expect(result).toStrictEqual({
      status: 1,
      stderr: 'No merge:\n- GitHub cannot be read: the tip of main or the PR\n',
    });
  },
);
