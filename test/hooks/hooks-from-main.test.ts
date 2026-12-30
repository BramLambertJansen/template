import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  lutimesSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { afterEach, describe, expect, test } from 'vitest';
import { GIT_ENV } from '../support/git-env.ts';

// ADR 0045 point 3: hooks run from main. A stub in .claude/hooks/ runs rails/hooks/<naam>.mjs as it stands on
// the remote main (anchor .claude/hooks/.cache/main, cache .claude/hooks/.cache/<tree-oid>/). Real temporary
// repos with a local bare remote; the real network never plays a part.
const STUB_SOURCE = path.join(process.cwd(), '.claude/hooks');
const STUB_FILES = ['role-gate.mjs', 'workflow.mjs', 'metrics.mjs', 'loader.mjs'];
const NAMES = ['role-gate', 'workflow', 'metrics'] as const;
type Name = (typeof NAMES)[number];
const dirs: string[] = [];

/** Default exit code of the script from main: the role gate uses 2, the other hooks 7. */
function defaultExit(name: Name): string {
  return name === 'role-gate' ? '2' : '7';
}

function tmp(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

function gitIn(cwd: string, input: string, ...args: string[]): string {
  const result = spawnSync('git', args, { cwd, input, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

function git(cwd: string, ...args: string[]): string {
  return gitIn(cwd, '', ...args);
}

/** A small hook script that echoes its environment, imports a helper from ./lib and stops with HOOK_EXIT. */
function scriptSource(version: string): string {
  return [
    "import { utimesSync, writeFileSync } from 'node:fs';",
    "import { helper } from './lib/helper.mjs';",
    'const chunks = [];',
    'for await (const chunk of process.stdin) chunks.push(chunk);',
    "if (process.env.RAN_FILE) writeFileSync(process.env.RAN_FILE, '1');",
    // Makes the own directory (the current version) old after the marking and before the cleanup by the loader.
    'if (process.env.HOOK_AGE) { const oud = new Date(Date.now() - 172800000); utimesSync(import.meta.dirname, oud, oud); }',
    "if (process.env.HOOK_CRASH) throw new Error('crash-from-main');",
    'process.stdout.write(JSON.stringify({',
    `  marker: ${JSON.stringify(version)},`,
    '  helper,',
    '  args: process.argv.slice(2),',
    "  stdin: Buffer.concat(chunks).toString('utf8'),",
    '  cwd: process.cwd(),',
    '  env: process.env.HOOK_ENV,',
    '}));',
    "process.stderr.write('stderr-from-main');",
    "process.exit(Number(process.env.HOOK_EXIT ?? '0'));",
    '',
  ].join('\n');
}

function hookFiles(version: string, names: readonly Name[] = NAMES): Record<string, string> {
  const files: Record<string, string> = { 'rails/hooks/lib/helper.mjs': "export const helper = 'helper-ok';\n" };
  for (const name of names) files[`rails/hooks/${name}.mjs`] = scriptSource(version);
  return files;
}

function write(dir: string, files: Record<string, string>) {
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), content);
  }
}

interface Repo {
  dir: string;
  bare: string;
  other: string;
}

/** Repo with main (stubs + `files`), a bare origin and a second clone with which we can move the remote main. */
function makeRepo(files: Record<string, string>): Repo {
  const dir = tmp('hvm-repo-');
  git(dir, 'init', '-q', '-b', 'main');
  mkdirSync(path.join(dir, '.claude/hooks'), { recursive: true });
  for (const file of STUB_FILES) {
    const source = path.join(STUB_SOURCE, file);
    if (existsSync(source)) copyFileSync(source, path.join(dir, '.claude/hooks', file));
  }
  write(dir, { 'README.md': 'x\n', ...files });
  // The cache and the anchor do not belong in git (otherwise a run changes the worktree).
  writeFileSync(path.join(dir, '.gitignore'), '.claude/hooks/.cache/\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'init');
  const bare = tmp('hvm-bare-');
  const other = path.join(tmp('hvm-other-'), 'clone');
  git(bare, 'init', '-q', '--bare', '-b', 'main');
  git(dir, 'remote', 'add', 'origin', bare);
  git(dir, 'push', '-q', 'origin', 'main');
  git(dir, 'fetch', '-q', 'origin');
  git(path.dirname(other), 'clone', '-q', bare, other);
  return { dir, bare, other };
}

/** Puts new files on the remote main; with `fetch` the local origin/main sees them too. */
function advanceRemote(repo: Repo, files: Record<string, string>, fetch = false) {
  write(repo.other, files);
  git(repo.other, 'add', '-A');
  git(repo.other, 'commit', '-q', '-m', 'advance');
  git(repo.other, 'push', '-q', 'origin', 'main');
  if (fetch) git(repo.dir, 'fetch', '-q', 'origin');
}

function pushSymlink(repo: Repo) {
  const link = path.join(repo.other, 'rails/hooks/lib/link');
  mkdirSync(path.dirname(link), { recursive: true });
  symlinkSync('/etc/passwd', link);
  git(repo.other, 'add', '-A');
  git(repo.other, 'commit', '-q', '-m', 'symlink');
  git(repo.other, 'push', '-q', 'origin', 'main');
}

function breakRemote(repo: Repo) {
  git(repo.dir, 'remote', 'set-url', 'origin', path.join(repo.bare, 'does-not-exist'));
}

interface RunOptions {
  args?: string[];
  input?: string;
  cwd?: string;
  env?: Record<string, string>;
}

function run(repo: Repo, name: Name, options: RunOptions = {}) {
  const stub = path.join(repo.dir, '.claude/hooks', `${name}.mjs`);
  const result = spawnSync(process.execPath, [stub, ...(options.args ?? [])], {
    input: options.input ?? '',
    cwd: options.cwd ?? repo.dir,
    encoding: 'utf8',
    env: { ...process.env, ...GIT_ENV, HOOK_EXIT: defaultExit(name), ...options.env },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

/** `werkstraat session-start` records the anchor; only werkstraat and meting use the network, the role gate never. */
function anchor(repo: Repo) {
  run(repo, 'workflow', { args: ['session-start'] });
}

function makeAnchored(files: Record<string, string>): Repo {
  const repo = makeRepo(files);
  anchor(repo);
  return repo;
}

function expected(version: string, fields: { args: string[]; stdin: string; cwd: string; env: string }) {
  return JSON.stringify({ marker: version, helper: 'helper-ok', ...fields });
}

const cacheDir = (repo: Repo) => path.join(repo.dir, '.claude/hooks/.cache');
const anchorFile = (repo: Repo) => path.join(cacheDir(repo), 'main');
const readAnchor = (repo: Repo) => readFileSync(anchorFile(repo), 'utf8').trim();
const remoteSha = (repo: Repo) => git(repo.bare, 'rev-parse', 'main');
const treeMap = (repo: Repo, sha: string) =>
  path.join(cacheDir(repo), git(repo.other, 'rev-parse', `${sha}:rails/hooks`));
const cacheMaps = (repo: Repo) =>
  existsSync(cacheDir(repo)) ? readdirSync(cacheDir(repo)).filter((entry) => /^[0-9a-f]{40}$/.test(entry)) : [];

function wipeCache(repo: Repo) {
  for (const map of cacheMaps(repo)) rmSync(path.join(cacheDir(repo), map), { recursive: true, force: true });
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('point 1: the stub runs rails/hooks/<naam>.mjs from main, transparently', () => {
  test.each(NAMES)(
    '1: %s passes args, stdin, env and cwd on and leaves stdout, stderr and exit code unchanged',
    (name) => {
      const repo = makeAnchored(hookFiles('main-version'));
      const sub = path.join(repo.dir, 'sub');
      mkdirSync(sub);

      const result = run(repo, name, {
        args: ['--a', 'b c'],
        input: 'stdin-content',
        cwd: sub,
        env: { HOOK_ENV: 'env-value' },
      });

      expect(result).toStrictEqual({
        status: Number(defaultExit(name)),
        stdout: expected('main-version', {
          args: ['--a', 'b c'],
          stdin: 'stdin-content',
          cwd: realpathSync(sub),
          env: 'env-value',
        }),
        stderr: 'stderr-from-main',
      });
    },
  );

  test('1: the repo follows from the directory of the stub, not from the cwd', () => {
    const repo = makeAnchored(hookFiles('main-version'));
    const elsewhere = tmp('hvm-elsewhere-');

    const result = run(repo, 'role-gate', { cwd: elsewhere, env: { HOOK_ENV: 'e' } });

    expect([result.status, result.stdout]).toStrictEqual([
      2,
      expected('main-version', { args: [], stdin: '', cwd: realpathSync(elsewhere), env: 'e' }),
    ]);
  });
});

describe('point 1/E: exit codes of the script', () => {
  test('E: rolhek with a script exit code other than 0 or 2 (7) becomes exit 2, output is still passed on', () => {
    const repo = makeAnchored(hookFiles('main-version'));

    const result = run(repo, 'role-gate', { env: { HOOK_EXIT: '7' } });

    expect(result.status).toBe(2);
    expect(result.stdout).toContain('"marker":"main-version"');
    expect(result.stderr).toContain('stderr-from-main');
  });

  test('E: rolhek with exit 0 from the script stays 0', () => {
    const repo = makeAnchored(hookFiles('main-version'));

    const result = run(repo, 'role-gate', { env: { HOOK_EXIT: '0' } });

    expect([result.status, result.stdout]).toStrictEqual([0, expect.stringContaining('"marker":"main-version"')]);
  });

  test('E: a crash of role-gate.mjs becomes exit 2', () => {
    const repo = makeAnchored(hookFiles('main-version'));

    const result = run(repo, 'role-gate', { env: { HOOK_CRASH: '1' } });

    expect(result.status).toBe(2);
    expect(result.stderr).toContain('crash-from-main');
  });

  test.each(['workflow', 'metrics'] as const)(
    'E: %s passes the exit code of the script on unchanged (7 and 0)',
    (name) => {
      const repo = makeAnchored(hookFiles('main-version'));

      const seven = run(repo, name, { env: { HOOK_EXIT: '7' } });
      const nul = run(repo, name, { env: { HOOK_EXIT: '0' } });

      expect([seven.status, nul.status]).toStrictEqual([7, 0]);
    },
  );

  // Lesson #995: in a gate event Claude Code lets a crash (exit 1) through; the loader turns it into exit 2.
  test.each(['post-edit', 'stop', 'subagent-stop'])(
    'E: werkstraat %s with exit code 7 or a crash becomes exit 2; 0 and 2 stay, output is still passed on',
    (event) => {
      const repo = makeAnchored(hookFiles('main-version'));
      const args = [event];

      const seven = run(repo, 'workflow', { args, env: { HOOK_EXIT: '7' } });
      const crash = run(repo, 'workflow', { args, env: { HOOK_CRASH: '1' } });
      const nul = run(repo, 'workflow', { args, env: { HOOK_EXIT: '0' } });
      const two = run(repo, 'workflow', { args, env: { HOOK_EXIT: '2' } });

      expect([seven.status, crash.status, nul.status, two.status]).toStrictEqual([2, 2, 0, 2]);
      expect(seven.stdout).toContain('"marker":"main-version"');
      expect(seven.stderr).toContain('rails/hooks/workflow.mjs gave exit code 7; the hook fails closed');
      expect(crash.stderr).toContain('crash-from-main');
    },
  );

  test('E: werkstraat stop with a load error (missing import, exit 1) becomes exit 2 with the message of the loader', () => {
    const repo = makeAnchored({
      ...hookFiles('main-version'),
      'rails/hooks/workflow.mjs': "import './lib/ontbreekt.mjs';\n",
    });

    const stop = run(repo, 'workflow', { args: ['stop'] });

    expect(stop.status).toBe(2);
    expect(stop.stderr).toContain('rails/hooks/workflow.mjs gave exit code 1; the hook fails closed');
  });

  test('E: werkstraat session-start passes another exit code on unchanged (lets through on purpose)', () => {
    const repo = makeAnchored(hookFiles('main-version'));

    const seven = run(repo, 'workflow', { args: ['session-start'], env: { HOOK_EXIT: '7' } });

    expect(seven.status).toBe(7);
  });
});

describe('point 2: local changes have no effect', () => {
  test('2: an uncommitted change and a change committed on the branch to rails/hooks are ignored', () => {
    const repo = makeAnchored(hookFiles('main-version'));
    git(repo.dir, 'checkout', '-q', '-b', 'feat/x');
    write(repo.dir, hookFiles('branch-version'));
    git(repo.dir, 'add', '-A');
    git(repo.dir, 'commit', '-q', '-m', 'branch');
    write(repo.dir, hookFiles('worktree-version'));

    const result = run(repo, 'role-gate');

    expect(result.stdout).toContain('"marker":"main-version"');
    expect(result.stdout).not.toContain('branch-version');
    expect(result.stdout).not.toContain('worktree-version');
  });
});

describe('point A: anchor from the remote, not from the local origin/main', () => {
  test('A: a local refs/remotes/origin/main with other hooks does not win over the remote', () => {
    const repo = makeRepo(hookFiles('main-version'));
    git(repo.dir, 'checkout', '-q', '-b', 'local');
    write(repo.dir, hookFiles('local-version'));
    git(repo.dir, 'add', '-A');
    git(repo.dir, 'commit', '-q', '-m', 'local');
    git(repo.dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    git(repo.dir, 'checkout', '-q', 'main');
    anchor(repo);

    const result = run(repo, 'role-gate');

    expect(result.stdout).toContain('"marker":"main-version"');
    expect(result.stdout).not.toContain('local-version');
  });

  test('A: the anchor .claude/hooks/.cache/main gets the commit SHA of the remote main', () => {
    const repo = makeAnchored(hookFiles('main-version'));

    expect(readAnchor(repo)).toBe(remoteSha(repo));
  });

  test('A: with an existing anchor a plain call runs the old version; werkstraat session-start refreshes the anchor', () => {
    const repo = makeAnchored(hookFiles('main-version'));
    advanceRemote(repo, hookFiles('main-version-2'));

    const plain = run(repo, 'role-gate');
    anchor(repo);
    const refreshed = readAnchor(repo);
    const afterwards = run(repo, 'role-gate');

    expect(plain.stdout).toContain('"marker":"main-version"');
    expect(refreshed).toBe(remoteSha(repo));
    expect(afterwards.stdout).toContain('"marker":"main-version-2"');
  });

  test('A: if the refresh fails and an anchor exists, the old anchor stays in force', () => {
    const repo = makeAnchored(hookFiles('main-version'));
    const old = readAnchor(repo);
    advanceRemote(repo, hookFiles('main-version-2'));
    breakRemote(repo);

    anchor(repo);
    const result = run(repo, 'role-gate');

    expect(readAnchor(repo)).toBe(old);
    expect(result.stdout).toContain('"marker":"main-version"');
    expect(result.stdout).not.toContain('main-version-2');
  });

  test('A: if the hook is not in the tree of the anchor, meting refreshes the anchor and runs the new version', () => {
    const repo = makeAnchored(hookFiles('main-version', ['workflow']));
    advanceRemote(repo, hookFiles('main-version-2', ['workflow', 'metrics']));

    const result = run(repo, 'metrics');

    expect(result.stdout).toContain('"marker":"main-version-2"');
    expect(readAnchor(repo)).toBe(remoteSha(repo));
  });
});

describe('point B: cache next to the stub, by tree oid of the anchor', () => {
  test('B: unpacked in .claude/hooks/.cache/<tree-oid>/ (not in the git common dir) and reused on the second call', () => {
    const repo = makeAnchored(hookFiles('main-version'));
    const map = treeMap(repo, remoteSha(repo));

    run(repo, 'role-gate');
    const first = statSync(path.join(map, 'role-gate.mjs'));
    const second = run(repo, 'role-gate');
    const after = statSync(path.join(map, 'role-gate.mjs'));

    expect(second.stdout).toContain('"marker":"main-version"');
    expect(cacheMaps(repo)).toStrictEqual([path.basename(map)]);
    expect([after.ino, after.mtimeMs]).toStrictEqual([first.ino, first.mtimeMs]);
    expect(existsSync(path.join(repo.dir, '.git/rails-hooks'))).toBe(false);
  });

  test('B: a new remote main with other content gives a new directory and the new version runs', () => {
    const repo = makeAnchored(hookFiles('main-version'));
    run(repo, 'role-gate');
    advanceRemote(repo, hookFiles('main-version-2'));
    anchor(repo);

    const result = run(repo, 'role-gate');

    expect(result.stdout).toContain('"marker":"main-version-2"');
    expect(cacheMaps(repo)).toHaveLength(2);
  });
});

describe('cleanup: werkstraat session-start removes old versions from the cache', () => {
  const OLD = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);

  /** Repo with two unpacked versions; the first is no longer the current one. */
  function withOldVersion() {
    const repo = makeAnchored(hookFiles('main-version'));
    const old = treeMap(repo, remoteSha(repo));
    advanceRemote(repo, hookFiles('main-version-2'));
    anchor(repo);
    return { repo, old, current: treeMap(repo, remoteSha(repo)) };
  }

  test('an old version and a leftover temporary directory older than a day disappear; current and anchor stay', () => {
    const { repo, old, current } = withOldVersion();
    const temporary = `${old}.tmp-1-1`;
    mkdirSync(temporary);
    utimesSync(old, OLD, OLD);
    utimesSync(temporary, OLD, OLD);

    const start = run(repo, 'workflow', { args: ['session-start'] });
    const afterwards = run(repo, 'role-gate');

    expect(start.status).toBe(7);
    expect([existsSync(old), existsSync(temporary)]).toStrictEqual([false, false]);
    expect(cacheMaps(repo)).toStrictEqual([path.basename(current)]);
    expect(readAnchor(repo)).toBe(remoteSha(repo));
    expect(afterwards.stdout).toContain('"marker":"main-version-2"');
  });

  test('an old version that changed less than a day ago stays', () => {
    const { repo, old } = withOldVersion();

    run(repo, 'workflow', { args: ['session-start'] });

    expect(existsSync(old)).toBe(true);
  });

  test('the current version stays, even when its directory is older than a day', () => {
    const { repo, current } = withOldVersion();

    const start = run(repo, 'workflow', { args: ['session-start'], env: { HOOK_AGE: '1' } });

    expect(Date.now() - statSync(current).mtimeMs).toBeGreaterThan(24 * 60 * 60 * 1000);
    expect([start.status, existsSync(current)]).toStrictEqual([7, true]);
  });

  test('a version another session used in the last day stays, however old the unpacking is', () => {
    const repo = makeAnchored(hookFiles('main-version'));
    const old = treeMap(repo, remoteSha(repo));
    utimesSync(old, OLD, OLD);
    run(repo, 'role-gate');
    advanceRemote(repo, hookFiles('main-version-2'));

    run(repo, 'workflow', { args: ['session-start'] });

    expect(existsSync(old)).toBe(true);
  });

  test('a plain call cleans up nothing', () => {
    const { repo, old } = withOldVersion();
    utimesSync(old, OLD, OLD);

    run(repo, 'role-gate');
    run(repo, 'workflow', { args: ['post-edit'] });

    expect(existsSync(old)).toBe(true);
  });

  test('a symlink with an oid name and a directory with another name stay, even when they are old', () => {
    const { repo } = withOldVersion();
    const outside = tmp('hvm-outside-');
    writeFileSync(path.join(outside, 'bewaar.txt'), 'x');
    const link = path.join(cacheDir(repo), 'a'.repeat(40));
    symlinkSync(outside, link);
    lutimesSync(link, OLD, OLD);
    const otherwise = path.join(cacheDir(repo), 'notes');
    mkdirSync(otherwise);
    utimesSync(otherwise, OLD, OLD);

    run(repo, 'workflow', { args: ['session-start'] });

    expect([existsSync(link), existsSync(path.join(outside, 'bewaar.txt')), existsSync(otherwise)]).toStrictEqual([
      true,
      true,
      true,
    ]);
  });

  // CHANGED (owner approval 2026-11-25): chmod does not make a directory undeletable for root, and the cloud container
  // runs as root (uid 0), so this setup cannot succeed there. In CI (not root) it tests the behaviour as usual.
  test.skipIf(process.getuid?.() === 0)(
    'a directory that cannot be removed does not change the outcome of the hook',
    () => {
      const { repo, old } = withOldVersion();
      const fixed = path.join(old, 'lib');
      chmodSync(fixed, 0o500);
      utimesSync(old, OLD, OLD);

      try {
        const start = run(repo, 'workflow', { args: ['session-start'] });

        expect([start.status, start.stderr, existsSync(fixed)]).toStrictEqual([7, 'stderr-from-main', true]);
        expect(start.stdout).toContain('"marker":"main-version-2"');
      } finally {
        chmodSync(fixed, 0o700);
      }
    },
  );
});

describe('point C: integrity of an existing cache directory', () => {
  const tampers: Record<string, (map: string) => void> = {
    'a changed file': (map) => {
      writeFileSync(path.join(map, 'role-gate.mjs'), "console.log('tampered');\n");
    },
    'a removed file': (map) => {
      rmSync(path.join(map, 'lib/helper.mjs'));
    },
    'an extra file': (map) => {
      writeFileSync(path.join(map, 'extra.mjs'), "console.log('extra');\n");
    },
  };

  test.each(Object.keys(tampers))('C: %s: the loader unpacks again and runs the real version from main', (name) => {
    const repo = makeAnchored(hookFiles('main-version'));
    const map = treeMap(repo, remoteSha(repo));
    run(repo, 'role-gate');
    tampers[name]?.(map);

    const result = run(repo, 'role-gate');

    expect(result.stdout).toContain('"marker":"main-version"');
    expect(result.stdout).toContain('"helper":"helper-ok"');
    expect(result.stdout).not.toContain('tampered');
    expect(existsSync(path.join(map, 'extra.mjs'))).toBe(false);
  });
});

describe('point D: replace objects do not count', () => {
  test('D: git replace on the blob of role-gate.mjs does not change what runs (empty cache)', () => {
    const repo = makeRepo(hookFiles('main-version'));
    const fake = path.join(tmp('hvm-fake-'), 'nep.mjs');
    writeFileSync(fake, scriptSource('replaced-version'));
    const real = git(repo.dir, 'rev-parse', 'origin/main:rails/hooks/role-gate.mjs');
    git(repo.dir, 'replace', real, git(repo.dir, 'hash-object', '-w', fake));
    anchor(repo);
    wipeCache(repo);

    const result = run(repo, 'role-gate');

    expect(result.stdout).toContain('"marker":"main-version"');
    expect(result.stdout).not.toContain('replaced-version');
  });
});

describe('point 4: relative imports', () => {
  test('4: ./lib/helper.mjs is found in the unpacked version', () => {
    const repo = makeRepo(hookFiles('main-version'));

    const result = run(repo, 'workflow');

    expect(result.status).toBe(7);
    expect(result.stdout).toContain('"helper":"helper-ok"');
  });
});

describe('point E: failure behavior (rolhek and werkstraat closed, meting open)', () => {
  const outcome = (name: Name) => (name === 'metrics' ? 0 : 2);

  function expected(name: Name, ran: string, result: ReturnType<typeof run>) {
    expect([result.status, existsSync(ran)]).toStrictEqual([outcome(name), false]);
    if (name !== 'metrics') expect(result.stderr.trim()).not.toBe('');
  }

  test.each(NAMES)('E: %s without an anchor and with an unreachable remote', (name) => {
    const ran = path.join(tmp('hvm-ran-'), 'ran');
    const repo = makeRepo(hookFiles('main-version'));
    breakRemote(repo);

    expected(name, ran, run(repo, name, { env: { RAN_FILE: ran } }));
  });

  test.each(NAMES)('E: %s when its script is not on main (also after a refresh)', (name) => {
    const ran = path.join(tmp('hvm-ran-'), 'ran');
    const repo = makeRepo(
      hookFiles(
        'main-version',
        NAMES.filter((other) => other !== name),
      ),
    );

    expected(name, ran, run(repo, name, { env: { RAN_FILE: ran } }));
  });

  test.each(NAMES)('E: %s when main holds a symlink under rails/hooks', (name) => {
    const ran = path.join(tmp('hvm-ran-'), 'ran');
    const repo = makeRepo(hookFiles('main-version'));
    pushSymlink(repo);

    expected(name, ran, run(repo, name, { env: { RAN_FILE: ran } }));
  });

  test('E: rolhek with an anchor whose main meanwhile holds a symlink under rails/hooks', () => {
    const ran = path.join(tmp('hvm-ran-'), 'ran');
    const repo = makeAnchored(hookFiles('main-version'));
    pushSymlink(repo);
    anchor(repo);

    expected('role-gate', ran, run(repo, 'role-gate', { env: { RAN_FILE: ran } }));
  });
});

describe('point F: the role gate never uses the network', () => {
  test.each(['workflow', 'metrics'] as const)(
    'F: %s fetches main when there is no anchor and the local origin/main lacks rails/hooks, and runs the main version',
    (name) => {
      const repo = makeRepo({});
      expect(() => git(repo.dir, 'rev-parse', 'origin/main:rails/hooks')).toThrow();
      advanceRemote(repo, hookFiles('main-version'));

      const result = run(repo, name);

      expect(result.status).toBe(7);
      expect(result.stdout).toContain('"marker":"main-version"');
    },
  );

  test('F: rolhek without an anchor gives exit 2 at once with a reason, without refreshing or running', () => {
    const repo = makeRepo({});
    advanceRemote(repo, hookFiles('main-version'));
    const local = git(repo.dir, 'rev-parse', 'refs/remotes/origin/main');

    const result = run(repo, 'role-gate');

    expect(result.status).toBe(2);
    expect(result.stderr.trim()).not.toBe('');
    expect(result.stdout).not.toContain('main-version');
    expect(existsSync(anchorFile(repo))).toBe(false);
    expect(git(repo.dir, 'rev-parse', 'refs/remotes/origin/main')).toBe(local);
  });

  test('F: if rolhek is not in the anchor, it is exit 2 at once and the anchor stays unchanged', () => {
    const repo = makeAnchored(hookFiles('main-version', ['workflow']));
    const old = readAnchor(repo);
    advanceRemote(repo, hookFiles('main-version-2'));

    const result = run(repo, 'role-gate');

    expect(result.status).toBe(2);
    expect(result.stderr.trim()).not.toBe('');
    expect(result.stdout).not.toContain('main-version');
    expect(readAnchor(repo)).toBe(old);
  });

  test('F: after a werkstraat session-start (which records the anchor) rolhek runs the main version', () => {
    const repo = makeRepo({});
    advanceRemote(repo, hookFiles('main-version'));

    anchor(repo);
    const result = run(repo, 'role-gate');

    expect(result.status).toBe(2);
    expect(result.stdout).toContain('"marker":"main-version"');
  });
});

describe('point G: forged object under the anchor', () => {
  type Kind = 'commit' | 'tree';
  type Entry = [mode: string, name: string, oid: string];

  function treeBody(entries: Entry[]): Buffer {
    return Buffer.concat(
      entries.map(([mode, name, oid]) => Buffer.concat([Buffer.from(`${mode} ${name}\0`), Buffer.from(oid, 'hex')])),
    );
  }

  /** Replaces the loose object `oid` with another object; git reads a loose object without checking the hash. */
  function forgeLoose(repo: Repo, oid: string, object: { type: string; body: Buffer }) {
    const { type, body } = object;
    const file = path.join(repo.dir, '.git/objects', oid.slice(0, 2), oid.slice(2));
    // rmSync without force throws when the object is not loose; no separate existence check before the write.
    expect(() => {
      rmSync(file);
    }, `${oid} must be a loose object`).not.toThrow();
    writeFileSync(file, deflateSync(Buffer.concat([Buffer.from(`${type} ${String(body.length)}\0`), body])));
  }

  function mktree(repo: Repo, entries: Entry[]): string {
    const lines = entries.map(([mode, name, oid]) => {
      const kind = mode === '40000' ? 'tree' : 'blob';
      return `${mode.padStart(6, '0')} ${kind} ${oid}\t${name}\n`;
    });
    return gitIn(repo.dir, lines.join(''), 'mktree');
  }

  /** Overwrites the commit or hooks tree object the anchor rests on with a loose object with other content. */
  function forge(repo: Repo, which: Kind) {
    const sha = readAnchor(repo);
    const evil = path.join(tmp('hvm-evil-'), 'evil.mjs');
    writeFileSync(evil, scriptSource('malicious'));
    const blob = git(repo.dir, 'hash-object', '-w', evil);
    const hooks: Entry[] = [
      ['40000', 'lib', git(repo.dir, 'rev-parse', `${sha}:rails/hooks/lib`)],
      ...NAMES.map((name): Entry => ['100644', `${name}.mjs`, blob]),
    ];
    const realHooks = git(repo.dir, 'rev-parse', `${sha}:rails/hooks`);
    if (which === 'tree') {
      forgeLoose(repo, realHooks, { type: 'tree', body: treeBody(hooks) });
      return;
    }
    const rails = mktree(repo, [['40000', 'hooks', mktree(repo, hooks)]]);
    const root = mktree(repo, [['40000', 'rails', rails]]);
    const who = 't <t@example.com> 0 +0000';
    const body = Buffer.from(`tree ${root}\nauthor ${who}\ncommitter ${who}\n\nforged\n`);
    forgeLoose(repo, sha, { type: 'commit', body });
    expect(git(repo.dir, 'cat-file', 'commit', sha)).toContain(`tree ${root}`);
  }

  for (const which of ['commit', 'tree'] as const) {
    test.each(NAMES)(`G: %s runs no code from a forged ${which} object under the anchor`, (name) => {
      const ran = path.join(tmp('hvm-ran-'), 'ran');
      const repo = makeAnchored(hookFiles('main-version'));
      forge(repo, which);
      wipeCache(repo);

      const result = run(repo, name, { env: { RAN_FILE: ran } });

      expect([result.status, existsSync(ran), result.stdout.includes('malicious')]).toStrictEqual([
        name === 'metrics' ? 0 : 2,
        false,
        false,
      ]);
      if (name !== 'metrics') expect(result.stderr.trim()).not.toBe('');
    });
  }
});

describe('status line: never the network, not in the loader either', () => {
  test('if the status line is not in the anchor, the stub does not refresh the anchor: empty line and exit 0', () => {
    const repo = makeAnchored(hookFiles('main-version', ['workflow']));
    advanceRemote(repo, { 'rails/hooks/status-line.mjs': scriptSource('main-version-2') });
    copyFileSync(path.join(STUB_SOURCE, 'status-line.mjs'), path.join(repo.dir, '.claude/hooks/status-line.mjs'));
    const old = readAnchor(repo);

    const result = spawnSync(process.execPath, [path.join(repo.dir, '.claude/hooks/status-line.mjs')], {
      input: '{}',
      cwd: repo.dir,
      encoding: 'utf8',
      env: { ...process.env, ...GIT_ENV },
    });

    expect([result.status, result.stdout]).toStrictEqual([0, '']);
    expect(readAnchor(repo)).toBe(old);
  });
});
