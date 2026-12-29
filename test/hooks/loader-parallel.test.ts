import { spawn, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { GIT_ENV } from '../support/git-env.ts';

// Spec cloud-toolchain-zelfherstel, AC-10: the loader (.claude/hooks/laden.mjs) for `werkstraat toolchain-herstel`.
// Real temporary repos with a local bare remote (like hooks-from-main.test.ts); the script from main is a small
// script that echoes its args and a version marker and stops with exit 7, so that passed-on output and exit code can
// be measured.
const STUB_SOURCE = path.join(process.cwd(), '.claude/hooks');
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tmp(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

function git(cwd: string, ...args: string[]): string {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}

const scriptOf = (version: string) =>
  [
    'for await (const _ of process.stdin);',
    `process.stdout.write('output:' + process.argv.slice(2).join(' ') + ':${version}\\n');`,
    'process.exit(7);',
    '',
  ].join('\n');

interface Repo {
  root: string;
  bare: string;
  cache: string;
}

function makeRepo(version = 'v1', withRemote = true, source?: string): Repo {
  const root = tmp('lp-repo-');
  git(root, 'init', '-q', '-b', 'main');
  mkdirSync(path.join(root, '.claude/hooks'), { recursive: true });
  for (const name of ['laden.mjs', 'werkstraat.mjs'])
    copyFileSync(path.join(STUB_SOURCE, name), path.join(root, '.claude/hooks', name));
  mkdirSync(path.join(root, 'rails/hooks'), { recursive: true });
  writeFileSync(path.join(root, 'rails/hooks/werkstraat.mjs'), source ?? scriptOf(version));
  writeFileSync(path.join(root, '.gitignore'), '.claude/hooks/.cache/\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'init');
  const bare = tmp('lp-bare-');
  git(bare, 'init', '-q', '--bare', '-b', 'main');
  git(root, 'remote', 'add', 'origin', bare);
  git(root, 'push', '-q', 'origin', 'main');
  if (!withRemote) git(root, 'remote', 'remove', 'origin');
  return { root, bare, cache: path.join(root, '.claude/hooks/.cache') };
}

/** Puts a new version of the script on the remote main. */
function advise(repo: Repo, version: string) {
  writeFileSync(path.join(repo.root, 'rails/hooks/werkstraat.mjs'), scriptOf(version));
  git(repo.root, 'commit', '-q', '-am', `to ${version}`);
  git(repo.root, 'push', '-q', 'origin', 'main');
}

interface Outcome {
  status: number | null;
  stdout: string;
  stderr: string;
}

function run(repo: Repo, args: string[], extra: Record<string, string | undefined> = {}): Promise<Outcome> {
  const cloud = 'CLAUDE_CODE_REMOTE' in extra ? extra : { CLAUDE_CODE_REMOTE: 'true', ...extra };
  return new Promise((resolve) => {
    const kind = spawn(process.execPath, [path.join(repo.root, '.claude/hooks/werkstraat.mjs'), ...args], {
      cwd: repo.root,
      env: { ...process.env, ...GIT_ENV, ...cloud },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    kind.stdout.on('data', (d: Buffer) => {
      stdout += d.toString();
    });
    kind.stderr.on('data', (d: Buffer) => {
      stderr += d.toString();
    });
    kind.on('close', (status) => {
      resolve({ status, stdout, stderr });
    });
    kind.stdin.end('{}');
  });
}

const boomOid = (repo: Repo) => git(repo.root, 'rev-parse', 'HEAD:rails/hooks');
const anchor = (repo: Repo) => readFileSync(path.join(repo.cache, 'main'), 'utf8').trim();

describe('cloud-toolchain-zelfherstel/AC-10 loader', () => {
  test('cloud-toolchain-zelfherstel/AC-10a two parallel runs on an empty cache, twenty times: output and exit code of the script, directory intact', async () => {
    const repo = makeRepo();
    for (let i = 0; i < 20; i++) {
      rmSync(repo.cache, { recursive: true, force: true });

      const [repair, start] = await Promise.all([run(repo, ['toolchain-herstel']), run(repo, ['session-start'])]);

      expect([repair.status, repair.stdout]).toStrictEqual([7, 'output:toolchain-herstel:v1\n']);
      expect([start.status, start.stdout]).toStrictEqual([7, 'output:session-start:v1\n']);
      const map = path.join(repo.cache, boomOid(repo));
      expect(readFileSync(path.join(map, 'werkstraat.mjs'), 'utf8')).toBe(scriptOf('v1'));
      expect(readdirSync(map).sort()).toStrictEqual(['.compleet', 'werkstraat.mjs']);
    }
  }, 120_000);

  test('cloud-toolchain-zelfherstel/AC-10b an already intact target directory is not removed or rewritten', async () => {
    const repo = makeRepo();
    await run(repo, ['toolchain-herstel']);
    const file = path.join(repo.cache, boomOid(repo), 'werkstraat.mjs');
    const earlier = statSync(file);

    const second = await run(repo, ['toolchain-herstel']);

    expect(second.status).toBe(7);
    expect(statSync(file).ino).toBe(earlier.ino);
    expect(statSync(file).mtimeMs).toBe(earlier.mtimeMs);
  });

  test('cloud-toolchain-zelfherstel/AC-10b a non-intact target directory stays under <tree-oid>.tmp-<pid>-<tijd>, next to an intact new version', async () => {
    const repo = makeRepo();
    await run(repo, ['toolchain-herstel']);
    const oid = boomOid(repo);
    const broken = path.join(repo.cache, oid, 'werkstraat.mjs');
    writeFileSync(broken, 'FORGED\n');

    const outcome = await run(repo, ['toolchain-herstel']);

    expect([outcome.status, outcome.stdout]).toStrictEqual([7, 'output:toolchain-herstel:v1\n']);
    expect(readFileSync(broken, 'utf8')).toBe(scriptOf('v1'));
    const gone = readdirSync(repo.cache).filter((name) => new RegExp(`^${oid}\\.tmp-\\d+-\\d+$`).test(name));
    expect(gone).toHaveLength(1);
    expect(readFileSync(path.join(repo.cache, gone[0] ?? '', 'werkstraat.mjs'), 'utf8')).toBe('FORGED\n');
  });

  test('cloud-toolchain-zelfherstel/AC-10c with a stale anchor toolchain-herstel refreshes the anchor and runs the script of the new main', async () => {
    const repo = makeRepo('v1');
    await run(repo, ['session-start']);
    const old = anchor(repo);
    advise(repo, 'v2');

    const outcome = await run(repo, ['toolchain-herstel']);

    expect(outcome.stdout).toBe('output:toolchain-herstel:v2\n');
    expect(anchor(repo)).not.toBe(old);
    expect(anchor(repo)).toBe(git(repo.root, 'rev-parse', 'HEAD'));
  });

  test('cloud-toolchain-zelfherstel/AC-10c without an anchor toolchain-herstel records the anchor', async () => {
    const repo = makeRepo();

    const outcome = await run(repo, ['toolchain-herstel']);

    expect(outcome.stdout).toBe('output:toolchain-herstel:v1\n');
    expect(anchor(repo)).toBe(git(repo.root, 'rev-parse', 'HEAD'));
  });

  test('cloud-toolchain-zelfherstel/AC-10c ruimOp runs after session-start, not after toolchain-herstel', async () => {
    const repo = makeRepo();
    await run(repo, ['session-start']);
    const old = path.join(repo.cache, 'b'.repeat(40));
    mkdirSync(old);
    const twoDays = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    utimesSync(old, twoDays, twoDays);

    await run(repo, ['toolchain-herstel']);
    const afterRepair = existsSync(old);
    await run(repo, ['session-start']);

    expect(afterRepair).toBe(true);
    expect(existsSync(old)).toBe(false);
  });

  test('cloud-toolchain-zelfherstel/AC-10d a loader error in toolchain-herstel gives exit 0 and the ! line on stdout, without "fails closed"', async () => {
    const repo = makeRepo('v1', false);

    const outcome = await run(repo, ['toolchain-herstel']);

    expect(outcome.status).toBe(0);
    expect(outcome.stdout).toContain('! toolchain-herstel not started (ADR 0045):');
    expect(outcome.stdout + outcome.stderr).not.toContain('fails closed');
  });

  test('cloud-toolchain-zelfherstel/AC-10e a planted .git/commondir: exit 0 and the message on stdout, like session-start', async () => {
    const repo = makeRepo();
    writeFileSync(path.join(repo.root, '.git/commondir'), '../../elders\n');

    const outcome = await run(repo, ['toolchain-herstel']);

    expect(outcome.status).toBe(0);
    expect(outcome.stdout).toMatch(/commondir\.geplant-\d+/);
    expect(existsSync(path.join(repo.root, '.git/commondir'))).toBe(false);
  });

  test('cloud-toolchain-zelfherstel/AC-10 K3 a script from main that crashes before its own try: exit 0 and one ! line on stdout in toolchain-herstel', async () => {
    const repo = makeRepo('v1', true, "throw new Error('boom while loading');\n");

    const outcome = await run(repo, ['toolchain-herstel']);

    const list = outcome.stdout.split('\n').filter((line) => line !== '');
    expect(outcome.status).toBe(0);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatch(/^! /);
  });

  test('cloud-toolchain-zelfherstel/AC-10 K2 local (CLAUDE_CODE_REMOTE not true) toolchain-herstel does not refresh the anchor: no ls-remote or fetch', async () => {
    const repo = makeRepo('v1');
    await run(repo, ['session-start']);
    advise(repo, 'v2');
    const stubs = tmp('lp-stubs-');
    const log = path.join(stubs, 'git.log');
    const real = (process.env['PATH'] ?? '')
      .split(path.delimiter)
      .map((dir) => path.join(dir, 'git'))
      .find((candidate) => existsSync(candidate));
    writeFileSync(path.join(stubs, 'git'), `#!/bin/sh\necho "$@" >> "${log}"\nexec ${real ?? 'git'} "$@"\n`, {
      mode: 0o755,
    });
    const filePath = { PATH: `${stubs}${path.delimiter}${process.env['PATH'] ?? ''}` };
    const used = () => (existsSync(log) ? readFileSync(log, 'utf8') : '');

    const local = await run(repo, ['toolchain-herstel'], { ...filePath, CLAUDE_CODE_REMOTE: undefined });
    const localLog = used();
    const cloud = await run(repo, ['toolchain-herstel'], { ...filePath, CLAUDE_CODE_REMOTE: 'true' });

    expect(['ls-remote', 'fetch'].filter((word) => localLog.includes(word))).toStrictEqual([]);
    expect(local.stdout).toBe('output:toolchain-herstel:v1\n');
    expect(used()).toContain('ls-remote');
    expect(cloud.stdout).toBe('output:toolchain-herstel:v2\n');
  });
});
