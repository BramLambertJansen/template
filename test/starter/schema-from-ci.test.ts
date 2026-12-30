import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import {
  commitAll,
  CORE,
  createApp,
  GENERATED,
  git,
  headOf,
  inputIds,
  NEW,
  OLD,
  runShell,
  SCHEMA,
  SNAPSHOT,
  tempDir,
  write,
  writeExec,
} from '../support/schema-from-ci.ts';

// Spec kit-schema-from-ci (docs/template/specs/kit-schema-from-ci.md): starter/scripts/kit/schema-from-ci.mjs, run as a
// process in a fixture app with a fake `gh` first on the PATH. The fake answers from files beside it and writes down
// every call. Every message is written here by hand from "The messages".

const REPOSITORY = 'owner/app';
const BOM = String.fromCharCode(0xfeff);
const LOG_LIMIT = 64 * 1024 * 1024;
const RUN = 900;
const JOB = 7001;
const ESCAPE_REFUSAL =
  'the response contains terminal escape sequences; pass --allow-escape-sequences to output it anyway';

const FAKE_GH = `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const here = __dirname;
const args = process.argv.slice(2);
fs.appendFileSync(path.join(here, 'calls.jsonl'), JSON.stringify(args) + '\\n');
const answers = JSON.parse(fs.readFileSync(path.join(here, 'gh.json'), 'utf8'));
const endpoint = args.find((arg) => arg.startsWith('repos/')) || '';
process.stdout.on('error', () => {});
const kind = endpoint.endsWith('/logs') ? 'logs' : endpoint.includes('/jobs?') ? 'jobs' : 'runs';
const id = (/\\/(?:runs|jobs)\\/(\\d+)\\//.exec(endpoint) || [])[1];
const fail = (answers.fail || {})[kind];
const respond = (stdout, stderr, code) => {
  process.stderr.write(stderr);
  process.stdout.write(stdout);
  process.exitCode = code;
};
if (fail) respond(fail.stdout, fail.stderr, fail.code);
else if (kind === 'runs') respond(JSON.stringify({ total_count: answers.runs.length, workflow_runs: answers.runs }), '', 0);
else if (kind === 'jobs' && answers.jobs[id]) respond(JSON.stringify({ total_count: answers.jobs[id].length, jobs: answers.jobs[id] }), '', 0);
else if (kind === 'logs' && answers.logs[id]) {
  if (answers.escapes && !args.includes('--allow-escape-sequences')) respond('', ${JSON.stringify(`${ESCAPE_REFUSAL}\n`)}, 1);
  else respond(fs.readFileSync(path.join(here, answers.logs[id])), '', 0);
} else respond('{"message":"Not Found"}', 'gh: Not Found (HTTP 404)\\n', 1);
`;

interface Failure {
  code: number;
  stdout: string;
  stderr: string;
}
interface Answers {
  runs: Record<string, unknown>[];
  jobs: Record<string, Record<string, unknown>[]>;
  logs: Record<string, string>;
  fail?: Partial<Record<'runs' | 'jobs' | 'logs', Failure>>;
  escapes?: boolean;
}

const httpError = (status: number): Failure => ({
  code: 1,
  stdout: JSON.stringify({ message: 'Refused', status: String(status) }),
  stderr: `gh: Refused (HTTP ${String(status)})\n`,
});

// ---- the job log, in the form of "What check:snapshot prints" -----------------------------------------------------

const sha256 = (content: string): string => createHash('sha256').update(content).digest('hex');

function block(file: string, content: string): string[] {
  const chunks =
    Buffer.from(content)
      .toString('base64')
      .match(/.{1,76}/g) ?? [];
  return [
    `>>> schema-from-ci begin ${file} sha256=${sha256(content)}`,
    ...chunks.map((chunk, index) => `schema-from-ci b64 ${file} ${String(index)} ${chunk}`),
    `<<< schema-from-ci end ${file}`,
  ];
}

interface Parts {
  inputs: string[];
  blocks: string[][];
}

const goodParts = (repo: string): Parts => ({
  inputs: [`schema-from-ci inputs ${inputIds(repo).join(' ')}`],
  blocks: GENERATED.map((file) => block(file, NEW[file])),
});

const logText = ({ inputs, blocks }: Parts): string[] => [
  '##[group]Run pnpm check:snapshot',
  '--- .runner-output/gen/schema.snapshot.repo.sql',
  '::stop-commands::token-1',
  ...inputs,
  ...blocks.flat(),
  '::token-1::',
  '✗ check:snapshot: generated files differ from the migrations',
];

const jobLog = (lines: readonly string[]): string =>
  `${BOM}${lines.map((line) => `2026-12-26T09:12:00.1234567Z ${line}`).join('\r\n')}\r\n`;

// ---- the fixture ---------------------------------------------------------------------------------------------------

let base = '';
const dirs: string[] = [];

beforeAll(() => {
  base = tempDir('schema-from-ci-base-');
  createApp(path.join(base, 'app'));
  git(path.join(base, 'app'), 'remote', 'add', 'origin', `https://github.com/${REPOSITORY}.git`);
  writeExec(base, 'bin/gh', FAKE_GH);
  // A folder with git and nothing else: a PATH without any gh.
  write(base, 'tools/.keep', '');
  symlinkSync('/usr/bin/git', path.join(base, 'tools/git'));
});

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
afterAll(() => {
  rmSync(base, { recursive: true, force: true });
});

interface Case {
  dir: string;
  repo: string;
  bin: string;
}

function fresh(): Case {
  const dir = tempDir('schema-from-ci-');
  dirs.push(dir);
  cpSync(base, dir, { recursive: true, verbatimSymlinks: true });
  return { dir, repo: path.join(dir, 'app'), bin: path.join(dir, 'bin') };
}

function ciRun(repo: string, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: RUN,
    path: '.github/workflows/ci.yml',
    event: 'pull_request',
    head_sha: headOf(repo),
    status: 'completed',
    conclusion: 'failure',
    repository: { full_name: REPOSITORY },
    head_repository: { full_name: REPOSITORY },
    ...over,
  };
}

const snapshotJob = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: JOB,
  name: 'check:snapshot',
  status: 'completed',
  conclusion: 'failure',
  ...over,
});
const OTHER_JOB = { id: 7000, name: 'lint', status: 'completed', conclusion: 'success' };

/** One red run with its job and a whole log. */
function redRun(c: Case, log?: string): Answers {
  write(c.bin, 'job.log', log ?? jobLog(logText(goodParts(c.repo))));
  return {
    runs: [ciRun(c.repo)],
    jobs: { [RUN]: [OTHER_JOB, snapshotJob()] },
    logs: { [JOB]: 'job.log' },
  };
}

interface Invocation {
  args?: string[];
  path?: string;
}

function command(c: Case, answers: Answers, { args = [], path: search }: Invocation = {}) {
  write(c.bin, 'gh.json', JSON.stringify(answers));
  return spawnSync(process.execPath, ['scripts/kit/schema-from-ci.mjs', ...args], {
    cwd: c.repo,
    encoding: 'utf8',
    timeout: 20_000,
    env: {
      HOME: c.dir,
      TMPDIR: tmpdir(),
      GIT_CONFIG_NOSYSTEM: '1',
      PATH: search ?? `${c.bin}:/usr/bin:/bin`,
    },
  });
}

function calls(c: Case): string[][] {
  const file = path.join(c.bin, 'calls.jsonl');
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .map((line) => z.array(z.string()).parse(JSON.parse(line)));
}

const contents = (repo: string): (string | null)[] =>
  GENERATED.map((file) => {
    const full = path.join(repo, file);
    return existsSync(full) ? readFileSync(full, 'utf8') : null;
  });

const sha7 = (c: Case): string => headOf(c.repo).slice(0, 7);
const runsEndpoint = (c: Case): string =>
  `repos/${REPOSITORY}/actions/runs?head_sha=${headOf(c.repo)}&event=pull_request&per_page=100`;
const JOBS_ENDPOINT = `repos/${REPOSITORY}/actions/runs/${String(RUN)}/jobs?per_page=100`;
const LOGS_ENDPOINT = `repos/${REPOSITORY}/actions/jobs/${String(JOB)}/logs`;
const apiArgs = (endpoint: string): string[] => ['api', '--hostname', 'github.com', endpoint];

// ---- the messages --------------------------------------------------------------------------------------------------

const E1 = 'this command takes no arguments: pnpm schema:from-ci.';
const E2 = 'this is not a checkout of an app with a commit and an origin on github.com.';
const e3 = (file: string): string =>
  `${file} is a symlink, or not a regular file or folder. Put a regular one back first.`;
const e4 = (files: string): string =>
  `${files} not committed. CI builds only what is pushed: commit and push, wait for check:snapshot, then run this again.`;
const e5 = (why: string): string =>
  `GitHub cannot be read with gh (${why}). Check that gh is installed and signed in to github.com, and run this command bare, as the only command: otherwise it stays in the sandbox.`;
const e6 = (sha: string): string =>
  `there is no CI run on ${sha} for a PR from this repository. Push this commit and open a PR for this branch. GitHub starts no run while the PR conflicts with main: bring main in first ("Merge conflicts" in docs/golden-path.md).`;
const e7 = (sha: string): string =>
  `check:snapshot is not finished on ${sha}. Wait until it is done, then run this again.`;
const e8 = (sha: string, why: string): string =>
  `check:snapshot has no usable result on ${sha}: ${why}. Run it again on GitHub or push a new commit, wait until it is done, then run this again.`;
const e8Log = (sha: string, why: string): string => e8(sha, `its log is incomplete or changed, ${why}`);
const e9 = (sha: string): string =>
  `check:snapshot is red on ${sha}, but its log holds no schema to take over. Read that log ("Red CI" in .claude/repo.md).`;
const E10 =
  'CI made the schema from other files than this branch has (migrations, db/ids.json, roles or generator), because it builds the branch together with main. Bring main in ("Merge conflicts" in docs/golden-path.md), push, wait for check:snapshot, then run this again.';
const E11 =
  "src/core/api/db/schema.ts would change, and that file is the kit's: a migration of this app changed a table of the kit. Undo that with a new migration. If this PR brings a kit release, or that file was changed here, put it back as the release has it.";
const green = (sha: string): string =>
  `✓ schema:from-ci: check:snapshot is green on ${sha}, so the generated files already match. Nothing was written.`;
const e12 = (sha: string, files: string): string =>
  `check:snapshot is green on ${sha}, but ${files} here differ from that commit. Put back what the commit has.`;
const written = (sha: string): string =>
  `✓ schema:from-ci: db/schema.snapshot.sql and src/api/db/schema.ts written from the log of check:snapshot on ${sha}. Read their git diff, then commit and push them: the green check:snapshot after that is the proof.`;

type Result = ReturnType<typeof command>;
const outcome = ({ status, stdout, stderr }: Result) => ({ status, stdout, stderr });

/** The refusal with this text, and all three generated files keep their bytes. */
const hold = (c: Case) => ({ repo: c.repo, files: contents(c.repo) });

function expectRefusal(before: ReturnType<typeof hold>, result: Result, text: string): void {
  expect(outcome(result)).toStrictEqual({
    status: 1,
    stdout: '',
    stderr: `✗ schema:from-ci: ${text} Nothing was written.\n`,
  });
  expect(contents(before.repo)).toStrictEqual(before.files);
}

const okWith = (line: string) => ({ status: 0, stdout: `${line}\n`, stderr: '' });
const FROM_LOG = [NEW[SNAPSHOT], NEW[SCHEMA], OLD[CORE]];

/** A whole log run, changed by `alter`, and what the command says about it. */
function refusedLog(alter: (parts: Parts) => Parts, text: (c: Case) => string): void {
  const c = fresh();
  const before = hold(c);
  const result = command(c, redRun(c, jobLog(logText(alter(goodParts(c.repo))))));
  expectRefusal(before, result, text(c));
}

const blockOf = (parts: Parts, index: number): string[] => parts.blocks[index] ?? [];
const withBlock = (parts: Parts, index: number, lines: string[]): Parts => ({
  ...parts,
  blocks: parts.blocks.map((old, at) => (at === index ? lines : old)),
});

// ---- the command ---------------------------------------------------------------------------------------------------

describe('the command', () => {
  test('kit-schema-from-ci/AC-1: what check:snapshot prints in CI gives byte for byte what db:generate writes', () => {
    const ci = fresh();
    const printed = runShell({ repo: ci.repo, script: 'scripts/check-snapshot.sh', env: { GITHUB_ACTIONS: 'true' } });
    expect(printed.status).toBe(1);
    const local = fresh();
    writeExec(local.bin, 'docker', '#!/bin/bash\nexit 0\n');
    expect(runShell({ repo: local.repo, script: 'scripts/db-generate.sh', bin: local.bin }).status).toBe(0);
    const expected = contents(local.repo);
    expect(expected).toStrictEqual(FROM_LOG);
    // GitHub mixes the two streams per line: foreign lines inside each block.
    const lines = `${printed.stdout}${printed.stderr}`
      .split('\n')
      .flatMap((line) =>
        line.startsWith('>>> schema-from-ci begin ')
          ? [line, '##[warning]a foreign line', ' ELIFECYCLE  Command failed with exit code 1.', '']
          : [line],
      );
    const c = fresh();

    const result = command(c, redRun(c, jobLog(lines)));

    expect(outcome(result)).toStrictEqual(okWith(written(sha7(c))));
    expect(contents(c.repo)).toStrictEqual(expected);
  });

  test('kit-schema-from-ci/AC-2: a run that ends with Written called gh exactly three times', () => {
    const c = fresh();

    const result = command(c, redRun(c));

    expect(outcome(result)).toStrictEqual(okWith(written(sha7(c))));
    expect(calls(c)).toStrictEqual([apiArgs(runsEndpoint(c)), apiArgs(JOBS_ENDPOINT), apiArgs(LOGS_ENDPOINT)]);
    expect(contents(c.repo)).toStrictEqual(FROM_LOG);
  });

  // GitHub gives the newest first, but the id decides, not the place in the list.
  test.each(['first', 'last'])('kit-schema-from-ci/AC-3: a newer green run, %s in the list, gives Green', (place) => {
    const c = fresh();
    const answers = redRun(c);
    const runs = [ciRun(c.repo, { id: 800 }), ciRun(c.repo, { conclusion: 'success' })];
    answers.runs = place === 'last' ? runs : runs.toReversed();
    answers.jobs = { 800: [snapshotJob({ id: 6001 })], [RUN]: [snapshotJob({ conclusion: 'success' })] };
    answers.logs = { 6001: 'job.log', [JOB]: 'job.log' };
    const before = contents(c.repo);

    const result = command(c, answers);

    expect(outcome(result)).toStrictEqual(okWith(green(sha7(c))));
    expect(calls(c)).toStrictEqual([apiArgs(runsEndpoint(c)), apiArgs(JOBS_ENDPOINT)]);
    expect(contents(c.repo)).toStrictEqual(before);
  });

  test.each(['first', 'last'])('kit-schema-from-ci/AC-3: a newer red run, %s in the list, counts', (place) => {
    const c = fresh();
    const answers = redRun(c);
    const runs = [ciRun(c.repo, { id: 800, conclusion: 'success' }), ciRun(c.repo)];
    answers.runs = place === 'last' ? runs : runs.toReversed();
    answers.jobs = { ...answers.jobs, 800: [snapshotJob({ id: 6001, conclusion: 'success' })] };

    const result = command(c, answers);

    expect(outcome(result)).toStrictEqual(okWith(written(sha7(c))));
  });

  const LOCAL: { name: string; change: (repo: string) => void; files: string }[] = [
    {
      name: 'a changed file',
      change: (repo) => {
        write(repo, SCHEMA, 'by hand\n');
      },
      files: SCHEMA,
    },
    {
      name: 'a deleted and a changed file',
      change: (repo) => {
        rmSync(path.join(repo, SNAPSHOT));
        write(repo, CORE, 'by hand\n');
      },
      files: `${SNAPSHOT}, ${CORE}`,
    },
  ];
  test.each(LOCAL)('kit-schema-from-ci/AC-41: green, but $name here is no "already match"', ({ change, files }) => {
    const c = fresh();
    const answers = redRun(c);
    answers.jobs = { [RUN]: [snapshotJob({ conclusion: 'success' })] };
    change(c.repo);
    const before = hold(c);

    const result = command(c, answers);

    expectRefusal(before, result, e12(sha7(c), files));
  });

  test('kit-schema-from-ci/AC-4: an argument is refused without a call to gh', () => {
    const c = fresh();
    const before = hold(c);

    const result = command(c, redRun(c), { args: ['5'] });

    expectRefusal(before, result, E1);
    expect(calls(c)).toStrictEqual([]);
  });

  const setUrl = (url: string) => (repo: string) => {
    git(repo, 'remote', 'set-url', 'origin', url);
  };
  const UNUSABLE: [string, (repo: string) => void][] = [
    ['no origin', (repo) => void git(repo, 'remote', 'remove', 'origin')],
    ['https://github.com.example.org/a/b', setUrl('https://github.com.example.org/a/b')],
    ['https://notgithub.com/a/b', setUrl('https://notgithub.com/a/b')],
    ['git@notgithub.com:a/b.git', setUrl('git@notgithub.com:a/b.git')],
    [
      'no commit',
      (repo) => {
        rmSync(path.join(repo, '.git'), { recursive: true });
        git(repo, 'init', '-q', '-b', 'main');
        git(repo, 'remote', 'add', 'origin', `https://github.com/${REPOSITORY}.git`);
      },
    ],
    [
      'no db/ids.json in the commit',
      (repo) => {
        rmSync(path.join(repo, 'db/ids.json'));
        commitAll(repo);
      },
    ],
  ];
  test.each(UNUSABLE)('kit-schema-from-ci/AC-5: %s is refused without a call to gh', (_, spoil) => {
    const c = fresh();
    const answers = redRun(c);
    spoil(c.repo);
    const before = hold(c);

    const result = command(c, answers);

    expectRefusal(before, result, E2);
    expect(calls(c)).toStrictEqual([]);
  });

  const UNCOMMITTED: [string, string[]][] = [
    ['a changed migration', ['db/migrations/20260101000000_init.sql']],
    ['a new migration', ['db/migrations/20260201000000_new.sql']],
    ['db/ids.json', ['db/ids.json']],
    ['a file in db/init', ['db/init/roles.sql']],
    ['a file in scripts/db', ['scripts/db/gen.sh']],
    ['scripts/db-introspect.mjs', ['scripts/db-introspect.mjs']],
    ['a new file in a new folder', ['scripts/db/new/gen.sh']],
    ['two changed files', ['db/ids.json', 'db/migrations/20260101000000_init.sql']],
  ];
  test.each(UNCOMMITTED)('kit-schema-from-ci/AC-6: %s not committed is refused with its path', (_, files) => {
    const c = fresh();
    const answers = redRun(c);
    for (const file of files) write(c.repo, file, 'changed\n');
    const before = hold(c);

    const result = command(c, answers);

    expectRefusal(before, result, e4(files.join(', ')));
    expect(calls(c)).toStrictEqual([]);
  });

  test('kit-schema-from-ci/AC-7: two files that differ from the commit are written again', () => {
    const c = fresh();
    write(c.repo, SNAPSHOT, 'from an earlier run, and longer than what comes\n'.repeat(100));
    write(c.repo, SCHEMA, 'from an earlier run\n');

    const result = command(c, redRun(c));

    expect(outcome(result)).toStrictEqual(okWith(written(sha7(c))));
    expect(contents(c.repo)).toStrictEqual(FROM_LOG);
  });

  test('kit-schema-from-ci/AC-7: a generated file that is not there is written', () => {
    const c = fresh();
    rmSync(path.join(c.repo, SCHEMA));

    const result = command(c, redRun(c));

    expect(outcome(result)).toStrictEqual(okWith(written(sha7(c))));
    expect(contents(c.repo)).toStrictEqual(FROM_LOG);
  });

  test('kit-schema-from-ci/AC-8: no gh on the PATH', () => {
    const c = fresh();
    const before = hold(c);

    const result = command(c, redRun(c), { path: path.join(c.dir, 'tools') });

    expectRefusal(before, result, e5('gh not found'));
  });

  const SIGNED_OUT: [string, Failure][] = [
    ['exit code 4', { code: 4, stdout: '', stderr: 'To get started with GitHub CLI, please run:  gh auth login\n' }],
    ['HTTP 401', httpError(401)],
  ];
  test.each(SIGNED_OUT)('kit-schema-from-ci/AC-9: a gh that gives %s is not signed in', (_, failure) => {
    const c = fresh();
    const before = hold(c);

    const result = command(c, { ...redRun(c), fail: { runs: failure } });

    expectRefusal(before, result, e5('not signed in'));
  });

  const ok = (stdout: string): Failure => ({ code: 0, stdout, stderr: '' });
  const UNREADABLE: { name: string; kind: 'runs' | 'jobs' | 'logs'; failure: Failure; why: string }[] = [
    { name: 'HTTP 403 on the runs', kind: 'runs', failure: httpError(403), why: 'HTTP 403' },
    { name: 'HTTP 403 on the log', kind: 'logs', failure: httpError(403), why: 'HTTP 403' },
    { name: 'no JSON for the runs', kind: 'runs', failure: ok('<html>'), why: 'no usable answer' },
    { name: 'no JSON for the jobs', kind: 'jobs', failure: ok('<html>'), why: 'no usable answer' },
    { name: 'runs without the list', kind: 'runs', failure: ok('{"total_count":0}'), why: 'no usable answer' },
    { name: 'jobs without the list', kind: 'jobs', failure: ok('{"total_count":0}'), why: 'no usable answer' },
  ];
  test.each(UNREADABLE)('kit-schema-from-ci/AC-10: $name is refused with the endpoint', ({ kind, failure, why }) => {
    const c = fresh();
    const before = hold(c);
    const endpoint = { runs: runsEndpoint(c), jobs: JOBS_ENDPOINT, logs: LOGS_ENDPOINT }[kind];

    const result = command(c, { ...redRun(c), fail: { [kind]: failure } });

    expectRefusal(before, result, e5(`${why} on ${endpoint}`));
  });

  const PLANTED: { name: string; tool: string; folder: string; onPath: (c: Case) => string }[] = [
    {
      name: 'a gh in node_modules/.bin',
      tool: 'gh',
      folder: 'node_modules/.bin',
      onPath: (c) => path.join(c.repo, 'node_modules/.bin'),
    },
    {
      name: 'a git in node_modules/.bin',
      tool: 'git',
      folder: 'node_modules/.bin',
      onPath: (c) => path.join(c.repo, 'node_modules/.bin'),
    },
    { name: 'a gh in a relative folder', tool: 'gh', folder: 'planted', onPath: () => 'planted' },
  ];
  test.each(PLANTED)('kit-schema-from-ci/AC-11: $name that comes first on the PATH is not started', (row) => {
    const c = fresh();
    const marker = path.join(c.dir, 'planted-ran');
    writeExec(c.repo, `${row.folder}/${row.tool}`, `#!/bin/sh\necho ran > '${marker}'\nexit 1\n`);

    const result = command(c, redRun(c), { path: `${row.onPath(c)}:${c.bin}:/usr/bin:/bin` });

    expect(outcome(result)).toStrictEqual(okWith(written(sha7(c))));
    expect(readdirSync(c.dir)).not.toContain('planted-ran');
  });

  test('kit-schema-from-ci/AC-12: a log refused for escape sequences is asked once more with the flag', () => {
    const c = fresh();

    const log = jobLog(['\u001B[36;1mscripts/check-snapshot.sh\u001B[0m', ...logText(goodParts(c.repo))]);

    const result = command(c, { ...redRun(c, log), escapes: true });

    expect(outcome(result)).toStrictEqual(okWith(written(sha7(c))));
    const made = calls(c);
    expect(made).toHaveLength(4);
    expect(made[2]).toStrictEqual(apiArgs(LOGS_ENDPOINT));
    expect(made[3]).toContain('--allow-escape-sequences');
    expect(made[3]?.filter((arg) => arg !== '--allow-escape-sequences')).toStrictEqual(apiArgs(LOGS_ENDPOINT));
  });
});

// ---- which run counts ----------------------------------------------------------------------------------------------

describe('which run counts', () => {
  const OTHERS: [string, Record<string, unknown> | null][] = [
    ['no run at all', null],
    ['another workflow file', { path: '.github/workflows/nightly.yml' }],
    ['the event push', { event: 'push' }],
    ['another head_sha', { head_sha: 'b'.repeat(40) }],
    ['another repository', { repository: { full_name: 'owner/other' } }],
  ];
  test.each(OTHERS)('kit-schema-from-ci/AC-13: %s is refused and names a PR that conflicts with main', (_, over) => {
    const c = fresh();
    const answers = redRun(c);
    answers.runs = over === null ? [] : [ciRun(c.repo, over)];
    const before = hold(c);

    const result = command(c, answers);

    expectRefusal(before, result, e6(sha7(c)));
    expect(calls(c)).toStrictEqual([apiArgs(runsEndpoint(c))]);
  });

  test('kit-schema-from-ci/AC-13: capitals in the name of the repository make no difference', () => {
    const c = fresh();
    git(c.repo, 'remote', 'set-url', 'origin', 'git@github.com:Owner/App.git');

    const result = command(c, redRun(c));

    expect(outcome(result)).toStrictEqual(okWith(written(sha7(c))));
  });

  const FORKS: [string, unknown][] = [
    ['another head_repository', { full_name: 'someone/app' }],
    ['no head_repository', null],
  ];
  test.each(FORKS)('kit-schema-from-ci/AC-14: a run with %s is refused and no log is read', (_, head) => {
    const c = fresh();
    const answers = redRun(c);
    answers.runs = [ciRun(c.repo, { head_repository: head })];
    const before = hold(c);

    const result = command(c, answers);

    expectRefusal(before, result, e6(sha7(c)));
    expect(calls(c)).toStrictEqual([apiArgs(runsEndpoint(c))]);
  });

  const UNFINISHED: [string, Record<string, unknown>[]][] = [
    ['a queued job', [snapshotJob({ status: 'queued', conclusion: null })]],
    ['a running job', [snapshotJob({ status: 'in_progress', conclusion: null })]],
    ['a running run without that job yet', [OTHER_JOB]],
  ];
  test.each(UNFINISHED)('kit-schema-from-ci/AC-15: %s is not finished, also beside an older red run', (_, jobs) => {
    const c = fresh();
    const answers = redRun(c);
    answers.runs = [ciRun(c.repo, { id: 800 }), ciRun(c.repo, { status: 'in_progress', conclusion: null })];
    answers.jobs = { 800: [snapshotJob({ id: 6001 })], [RUN]: jobs };
    answers.logs = { 6001: 'job.log' };
    const before = hold(c);

    const result = command(c, answers);

    expectRefusal(before, result, e7(sha7(c)));
  });

  const NEAR = [
    { id: 7002, name: 'gate:slow (check:snapshot)', status: 'completed', conclusion: 'failure' },
    { id: 7003, name: 'check:snapshot-extra', status: 'completed', conclusion: 'failure' },
  ];
  const NO_RESULT: [string, Record<string, unknown>[], string][] = [
    ['no job of that name', [OTHER_JOB, ...NEAR], 'the run has no such job'],
    ['two jobs of that name', [snapshotJob(), snapshotJob({ id: 7004 })], 'the run has that job twice'],
    ['a cancelled job', [snapshotJob({ conclusion: 'cancelled' })], 'it ended as cancelled'],
    ['a job that timed out', [snapshotJob({ conclusion: 'timed_out' })], 'it ended as timed_out'],
  ];
  test.each(NO_RESULT)('kit-schema-from-ci/AC-16: a completed run with %s', (_, jobs, why) => {
    const c = fresh();
    const answers = redRun(c);
    answers.jobs = { [RUN]: jobs };
    const before = hold(c);

    const result = command(c, answers);

    expectRefusal(before, result, e8(sha7(c), why));
  });

  test.each([410, 404])('kit-schema-from-ci/AC-17: a log that answers %s is gone', (status) => {
    const c = fresh();
    const before = hold(c);

    const result = command(c, { ...redRun(c), fail: { logs: httpError(status) } });

    expectRefusal(before, result, e8(sha7(c), 'its log is gone'));
  });
});

// ---- the log -------------------------------------------------------------------------------------------------------

describe('the log', () => {
  test('kit-schema-from-ci/AC-18: a red job without an inputs line and without a block', () => {
    refusedLog(
      () => ({ inputs: [], blocks: [] }),
      (c) => e9(sha7(c)),
    );
  });

  test('kit-schema-from-ci/AC-19: a log with an inputs line and no block at all', () => {
    refusedLog(
      (parts) => ({ ...parts, blocks: [] }),
      (c) => e8Log(sha7(c), `${SNAPSHOT} is missing`),
    );
  });

  test.each(GENERATED.map((file, index) => ({ file, index })))(
    'kit-schema-from-ci/AC-19: a log without the block of $file',
    ({ file, index }) => {
      refusedLog(
        (parts) => withBlock(parts, index, []),
        (c) => e8Log(sha7(c), `${file} is missing`),
      );
    },
  );

  test.each(GENERATED.map((file, index) => ({ file, index })))(
    'kit-schema-from-ci/AC-20: a log with the whole block of $file twice',
    ({ file, index }) => {
      refusedLog(
        (parts) => ({ ...parts, blocks: [...parts.blocks, blockOf(parts, index)] }),
        (c) => e8Log(sha7(c), `${file} is there twice`),
      );
    },
  );

  test('kit-schema-from-ci/AC-21: a log that stops halfway in the last block', () => {
    const c = fresh();
    const lines = logText(goodParts(c.repo));
    const first = lines.findIndex((line) => line.startsWith(`schema-from-ci b64 ${CORE} 0 `));
    expect(lines[first + 1]).toContain(`schema-from-ci b64 ${CORE} 1 `);
    const before = hold(c);

    const result = command(c, redRun(c, jobLog(lines.slice(0, first + 1))));

    expectRefusal(before, result, e8Log(sha7(c), `${CORE} has no end`));
  });

  const NUMBERED: [string, (lines: string[]) => string[]][] = [
    ['a numbered line that is gone', (lines) => lines.filter((_, at) => at !== 2)],
    ['a numbered line that is there twice', (lines) => lines.flatMap((line, at) => (at === 2 ? [line, line] : [line]))],
    [
      'a number that is no number',
      (lines) => lines.map((line, at) => (at === 2 ? line.replace(' 1 ', ' one ') : line)),
    ],
  ];
  test.each(NUMBERED)('kit-schema-from-ci/AC-22: a block with %s', (_, alter) => {
    refusedLog(
      (parts) => {
        expect(blockOf(parts, 0)[2]).toContain(` ${SNAPSHOT} 1 `);
        expect(blockOf(parts, 0)[3]).toContain(` ${SNAPSHOT} 2 `);
        return withBlock(parts, 0, alter(blockOf(parts, 0)));
      },
      (c) => e8Log(sha7(c), `${SNAPSHOT} misses a line or has one twice`),
    );
  });

  test.each(GENERATED.map((file, index) => ({ file, index })))(
    'kit-schema-from-ci/AC-23: one other character of base64 in the block of $file',
    ({ file, index }) => {
      refusedLog(
        (parts) => {
          const prefix = `schema-from-ci b64 ${file} 0 `;
          const lines = blockOf(parts, index).map((line) => {
            if (!line.startsWith(prefix)) return line;
            const rest = line.slice(prefix.length);
            return `${prefix}${rest.startsWith('A') ? 'B' : 'A'}${rest.slice(1)}`;
          });
          expect(lines).not.toStrictEqual(blockOf(parts, index));
          return withBlock(parts, index, lines);
        },
        (c) => e8Log(sha7(c), `the content of ${file} does not have its sha256`),
      );
    },
  );

  // The absolute path lies in the folder of the case, so that a fault writes nothing outside it.
  const FOREIGN: [string, (c: Case) => string][] = [
    ['package.json', () => 'package.json'],
    ['../outside.txt', () => '../outside.txt'],
    ['an absolute path (/tmp/outside.txt)', (c) => path.join(c.dir, 'absolute-outside.txt')],
  ];
  test.each(FOREIGN)('kit-schema-from-ci/AC-24: a fourth block for %s', (_, name) => {
    const c = fresh();
    const foreign = name(c);
    const target = path.resolve(c.repo, foreign);
    expect(readdirSync(path.dirname(target))).not.toContain(path.basename(target));
    const parts = goodParts(c.repo);
    const before = hold(c);

    const result = command(
      c,
      redRun(c, jobLog(logText({ ...parts, blocks: [...parts.blocks, block(foreign, 'foreign\n')] }))),
    );

    expectRefusal(before, result, e8Log(sha7(c), 'it names a file that this command does not write'));
    expect(readdirSync(path.dirname(target))).not.toContain(path.basename(target));
    expect(`${result.stdout}${result.stderr}`).not.toContain(foreign);
  });

  const INPUT_LINES: [string, (line: string) => string[]][] = [
    ['no inputs line', () => []],
    ['the inputs line twice', (line) => [line, line]],
    ['an inputs line with four ids', (line) => [line.split(' ').slice(0, -1).join(' ')]],
  ];
  test.each(INPUT_LINES)('kit-schema-from-ci/AC-25: %s', (_, alter) => {
    refusedLog(
      (parts) => ({ ...parts, inputs: alter(parts.inputs[0] ?? '') }),
      (c) => e8Log(sha7(c), 'the line with the inputs is missing, double or odd'),
    );
  });

  /** A whole log, filled with other lines up to exactly `size` bytes. */
  function logOfSize(repo: string, size: number): string {
    const log = jobLog(logText(goodParts(repo)));
    const rest = size - Buffer.byteLength(log);
    const line = `${'x'.repeat(1023)}\n`;
    return `${log}${line.repeat(Math.floor(rest / 1024))}${'y'.repeat(rest % 1024)}`;
  }

  test('kit-schema-from-ci/AC-26: a log above 64 MiB is refused', () => {
    const c = fresh();
    const log = logOfSize(c.repo, LOG_LIMIT + 1);
    expect(Buffer.byteLength(log)).toBe(LOG_LIMIT + 1);
    const before = hold(c);

    const result = command(c, redRun(c, log));

    expectRefusal(before, result, e8Log(sha7(c), 'it is larger than 64 MiB'));
  });

  test('kit-schema-from-ci/AC-26: a log of exactly 64 MiB is read', () => {
    const c = fresh();

    const result = command(c, redRun(c, logOfSize(c.repo, LOG_LIMIT)));

    expect(outcome(result)).toStrictEqual(okWith(written(sha7(c))));
  });
});

// ---- what belongs to this checkout ---------------------------------------------------------------------------------

describe('what belongs to this checkout', () => {
  const OTHER_BUILDS: [string, string][] = [
    ['one migration more, as when main has it', 'db/migrations/20260201000000_main.sql'],
    ['another db/ids.json', 'db/ids.json'],
    ['another file in scripts/db', 'scripts/db/gen.sh'],
    ['another file in db/init', 'db/init/roles.sql'],
    ['another generator', 'scripts/db-introspect.mjs'],
  ];
  test.each(OTHER_BUILDS)('kit-schema-from-ci/AC-27: a log of a build with %s', (_, file) => {
    const c = fresh();
    const head = headOf(c.repo);
    write(c.repo, file, 'as CI had it\n');
    commitAll(c.repo);
    const other = inputIds(c.repo);
    git(c.repo, 'reset', '-q', '--hard', head);
    expect(other).not.toStrictEqual(inputIds(c.repo));
    const parts = { ...goodParts(c.repo), inputs: [`schema-from-ci inputs ${other.join(' ')}`] };
    const before = hold(c);

    const result = command(c, redRun(c, jobLog(logText(parts))));

    expectRefusal(before, result, E10);
  });

  test('kit-schema-from-ci/AC-28: a log in which the core schema differs from the local file', () => {
    refusedLog(
      (parts) => withBlock(parts, 2, block(CORE, `${OLD[CORE]}export const added = 1;\n`)),
      () => E11,
    );
  });

  const listing = (folder: string): [string, string][] =>
    readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry): [string, string] => {
        const full = path.join(entry.parentPath, entry.name);
        return [path.relative(folder, full), readFileSync(full, 'utf8')];
      })
      .sort(([a], [b]) => a.localeCompare(b));

  test.each(['db', SNAPSHOT, 'src/api/db', SCHEMA, CORE])(
    'kit-schema-from-ci/AC-29: a committed symlink in place of %s is refused without a call to gh',
    (link) => {
      const c = fresh();
      const outside = path.join(c.dir, 'outside');
      write(outside, '.keep', '');
      renameSync(path.join(c.repo, link), path.join(outside, path.basename(link)));
      symlinkSync(path.join(outside, path.basename(link)), path.join(c.repo, link));
      commitAll(c.repo);
      // The ids of the inputs cannot be read through a linked db; the log is then never reached.
      const answers = redRun(c, link === 'db' ? 'not read\n' : undefined);
      const before = hold(c);
      const behind = listing(outside);

      const result = command(c, answers);

      expectRefusal(before, result, e3(link));
      expect(listing(outside)).toStrictEqual(behind);
      expect(calls(c)).toStrictEqual([]);
    },
  );
});
