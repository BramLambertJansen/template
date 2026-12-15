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

// Spec cloud-toolchain-zelfherstel, AC-10: the loader (.claude/hooks/laden.mjs) for `werkstraat toolchain-herstel`.
// Real temporary repos with a local bare remote (like hooks-van-main.test.ts); the script from main is a small
// script that echoes its args and a version marker and stops with exit 7, so that passed-on output and exit code can
// be measured.
const STUB_SOURCE = path.join(process.cwd(), '.claude/hooks');
const dirs: string[] = [];
const GIT_ENV = {
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@example.com',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@example.com',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
};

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

const scriptVan = (versie: string) =>
  [
    'for await (const _ of process.stdin);',
    `process.stdout.write('output:' + process.argv.slice(2).join(' ') + ':${versie}\\n');`,
    'process.exit(7);',
    '',
  ].join('\n');

interface Repo {
  root: string;
  bare: string;
  cache: string;
}

function makeRepo(versie = 'v1', metRemote = true, bron?: string): Repo {
  const root = tmp('lp-repo-');
  git(root, 'init', '-q', '-b', 'main');
  mkdirSync(path.join(root, '.claude/hooks'), { recursive: true });
  for (const naam of ['laden.mjs', 'werkstraat.mjs'])
    copyFileSync(path.join(STUB_SOURCE, naam), path.join(root, '.claude/hooks', naam));
  mkdirSync(path.join(root, 'rails/hooks'), { recursive: true });
  writeFileSync(path.join(root, 'rails/hooks/werkstraat.mjs'), bron ?? scriptVan(versie));
  writeFileSync(path.join(root, '.gitignore'), '.claude/hooks/.cache/\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'init');
  const bare = tmp('lp-bare-');
  git(bare, 'init', '-q', '--bare', '-b', 'main');
  git(root, 'remote', 'add', 'origin', bare);
  git(root, 'push', '-q', 'origin', 'main');
  if (!metRemote) git(root, 'remote', 'remove', 'origin');
  return { root, bare, cache: path.join(root, '.claude/hooks/.cache') };
}

/** Puts a new version of the script on the remote main. */
function adviseer(repo: Repo, versie: string) {
  writeFileSync(path.join(repo.root, 'rails/hooks/werkstraat.mjs'), scriptVan(versie));
  git(repo.root, 'commit', '-q', '-am', `to ${versie}`);
  git(repo.root, 'push', '-q', 'origin', 'main');
}

interface Uitkomst {
  status: number | null;
  stdout: string;
  stderr: string;
}

function draai(repo: Repo, args: string[], extra: Record<string, string | undefined> = {}): Promise<Uitkomst> {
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
const anker = (repo: Repo) => readFileSync(path.join(repo.cache, 'main'), 'utf8').trim();

describe('cloud-toolchain-zelfherstel/AC-10 loader', () => {
  test('cloud-toolchain-zelfherstel/AC-10a two parallel runs on an empty cache, twenty times: output and exit code of the script, directory intact', async () => {
    const repo = makeRepo();
    for (let i = 0; i < 20; i++) {
      rmSync(repo.cache, { recursive: true, force: true });

      const [herstel, start] = await Promise.all([draai(repo, ['toolchain-herstel']), draai(repo, ['session-start'])]);

      expect([herstel.status, herstel.stdout]).toStrictEqual([7, 'output:toolchain-herstel:v1\n']);
      expect([start.status, start.stdout]).toStrictEqual([7, 'output:session-start:v1\n']);
      const map = path.join(repo.cache, boomOid(repo));
      expect(readFileSync(path.join(map, 'werkstraat.mjs'), 'utf8')).toBe(scriptVan('v1'));
      expect(readdirSync(map).sort()).toStrictEqual(['.compleet', 'werkstraat.mjs']);
    }
  }, 120_000);

  test('cloud-toolchain-zelfherstel/AC-10b an already intact target directory is not removed or rewritten', async () => {
    const repo = makeRepo();
    await draai(repo, ['toolchain-herstel']);
    const bestand = path.join(repo.cache, boomOid(repo), 'werkstraat.mjs');
    const eerder = statSync(bestand);

    const tweede = await draai(repo, ['toolchain-herstel']);

    expect(tweede.status).toBe(7);
    expect(statSync(bestand).ino).toBe(eerder.ino);
    expect(statSync(bestand).mtimeMs).toBe(eerder.mtimeMs);
  });

  test('cloud-toolchain-zelfherstel/AC-10b a non-intact target directory stays under <tree-oid>.tmp-<pid>-<tijd>, next to an intact new version', async () => {
    const repo = makeRepo();
    await draai(repo, ['toolchain-herstel']);
    const oid = boomOid(repo);
    const kapot = path.join(repo.cache, oid, 'werkstraat.mjs');
    writeFileSync(kapot, 'FORGED\n');

    const uitkomst = await draai(repo, ['toolchain-herstel']);

    expect([uitkomst.status, uitkomst.stdout]).toStrictEqual([7, 'output:toolchain-herstel:v1\n']);
    expect(readFileSync(kapot, 'utf8')).toBe(scriptVan('v1'));
    const weg = readdirSync(repo.cache).filter((naam) => new RegExp(`^${oid}\\.tmp-\\d+-\\d+$`).test(naam));
    expect(weg).toHaveLength(1);
    expect(readFileSync(path.join(repo.cache, weg[0] ?? '', 'werkstraat.mjs'), 'utf8')).toBe('FORGED\n');
  });

  test('cloud-toolchain-zelfherstel/AC-10c with a stale anchor toolchain-herstel refreshes the anchor and runs the script of the new main', async () => {
    const repo = makeRepo('v1');
    await draai(repo, ['session-start']);
    const oud = anker(repo);
    adviseer(repo, 'v2');

    const uitkomst = await draai(repo, ['toolchain-herstel']);

    expect(uitkomst.stdout).toBe('output:toolchain-herstel:v2\n');
    expect(anker(repo)).not.toBe(oud);
    expect(anker(repo)).toBe(git(repo.root, 'rev-parse', 'HEAD'));
  });

  test('cloud-toolchain-zelfherstel/AC-10c without an anchor toolchain-herstel records the anchor', async () => {
    const repo = makeRepo();

    const uitkomst = await draai(repo, ['toolchain-herstel']);

    expect(uitkomst.stdout).toBe('output:toolchain-herstel:v1\n');
    expect(anker(repo)).toBe(git(repo.root, 'rev-parse', 'HEAD'));
  });

  test('cloud-toolchain-zelfherstel/AC-10c ruimOp runs after session-start, not after toolchain-herstel', async () => {
    const repo = makeRepo();
    await draai(repo, ['session-start']);
    const oud = path.join(repo.cache, 'b'.repeat(40));
    mkdirSync(oud);
    const tweeDagen = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    utimesSync(oud, tweeDagen, tweeDagen);

    await draai(repo, ['toolchain-herstel']);
    const naHerstel = existsSync(oud);
    await draai(repo, ['session-start']);

    expect(naHerstel).toBe(true);
    expect(existsSync(oud)).toBe(false);
  });

  test('cloud-toolchain-zelfherstel/AC-10d a loader error in toolchain-herstel gives exit 0 and the ! line on stdout, without "fails closed"', async () => {
    const repo = makeRepo('v1', false);

    const uitkomst = await draai(repo, ['toolchain-herstel']);

    expect(uitkomst.status).toBe(0);
    expect(uitkomst.stdout).toContain('! toolchain-herstel not started (ADR 0045):');
    expect(uitkomst.stdout + uitkomst.stderr).not.toContain('fails closed');
  });

  test('cloud-toolchain-zelfherstel/AC-10e a planted .git/commondir: exit 0 and the message on stdout, like session-start', async () => {
    const repo = makeRepo();
    writeFileSync(path.join(repo.root, '.git/commondir'), '../../elders\n');

    const uitkomst = await draai(repo, ['toolchain-herstel']);

    expect(uitkomst.status).toBe(0);
    expect(uitkomst.stdout).toMatch(/commondir\.geplant-\d+/);
    expect(existsSync(path.join(repo.root, '.git/commondir'))).toBe(false);
  });

  test('cloud-toolchain-zelfherstel/AC-10 K3 a script from main that crashes before its own try: exit 0 and one ! line on stdout in toolchain-herstel', async () => {
    const repo = makeRepo('v1', true, "throw new Error('boom while loading');\n");

    const uitkomst = await draai(repo, ['toolchain-herstel']);

    const lijst = uitkomst.stdout.split('\n').filter((regel) => regel !== '');
    expect(uitkomst.status).toBe(0);
    expect(lijst).toHaveLength(1);
    expect(lijst[0]).toMatch(/^! /);
  });

  test('cloud-toolchain-zelfherstel/AC-10 K2 local (CLAUDE_CODE_REMOTE not true) toolchain-herstel does not refresh the anchor: no ls-remote or fetch', async () => {
    const repo = makeRepo('v1');
    await draai(repo, ['session-start']);
    adviseer(repo, 'v2');
    const stubs = tmp('lp-stubs-');
    const log = path.join(stubs, 'git.log');
    const echt = (process.env['PATH'] ?? '')
      .split(path.delimiter)
      .map((dir) => path.join(dir, 'git'))
      .find((kandidaat) => existsSync(kandidaat));
    writeFileSync(path.join(stubs, 'git'), `#!/bin/sh\necho "$@" >> "${log}"\nexec ${echt ?? 'git'} "$@"\n`, {
      mode: 0o755,
    });
    const pad = { PATH: `${stubs}${path.delimiter}${process.env['PATH'] ?? ''}` };
    const gebruikt = () => (existsSync(log) ? readFileSync(log, 'utf8') : '');

    const lokaal = await draai(repo, ['toolchain-herstel'], { ...pad, CLAUDE_CODE_REMOTE: undefined });
    const lokaalLog = gebruikt();
    const cloud = await draai(repo, ['toolchain-herstel'], { ...pad, CLAUDE_CODE_REMOTE: 'true' });

    expect(['ls-remote', 'fetch'].filter((woord) => lokaalLog.includes(woord))).toStrictEqual([]);
    expect(lokaal.stdout).toBe('output:toolchain-herstel:v1\n');
    expect(gebruikt()).toContain('ls-remote');
    expect(cloud.stdout).toBe('output:toolchain-herstel:v2\n');
  });
});
