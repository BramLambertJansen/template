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

// ADR 0045 point 3: hooks run from main. A stub in .claude/hooks/ runs rails/hooks/<naam>.mjs as it stands on
// the remote main (anchor .claude/hooks/.cache/main, cache .claude/hooks/.cache/<tree-oid>/). Real temporary
// repos with a local bare remote; the real network never plays a part.
const STUB_SOURCE = path.join(process.cwd(), '.claude/hooks');
const STUB_FILES = ['rolhek.mjs', 'werkstraat.mjs', 'meting.mjs', 'laden.mjs'];
const NAMES = ['rolhek', 'werkstraat', 'meting'] as const;
type Naam = (typeof NAMES)[number];
const dirs: string[] = [];

const GIT_ENV = {
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@example.com',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@example.com',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
};

/** Default exit code of the script from main: the role gate uses 2, the other hooks 7. */
function defaultExit(naam: Naam): string {
  return naam === 'rolhek' ? '2' : '7';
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
    'if (process.env.HOOK_VEROUDER) { const oud = new Date(Date.now() - 172800000); utimesSync(import.meta.dirname, oud, oud); }',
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

function hookFiles(version: string, names: readonly Naam[] = NAMES): Record<string, string> {
  const files: Record<string, string> = { 'rails/hooks/lib/helper.mjs': "export const helper = 'helper-ok';\n" };
  for (const naam of names) files[`rails/hooks/${naam}.mjs`] = scriptSource(version);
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

function run(repo: Repo, naam: Naam, options: RunOptions = {}) {
  const stub = path.join(repo.dir, '.claude/hooks', `${naam}.mjs`);
  const result = spawnSync(process.execPath, [stub, ...(options.args ?? [])], {
    input: options.input ?? '',
    cwd: options.cwd ?? repo.dir,
    encoding: 'utf8',
    env: { ...process.env, ...GIT_ENV, HOOK_EXIT: defaultExit(naam), ...options.env },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

/** `werkstraat session-start` records the anchor; only werkstraat and meting use the network, the role gate never. */
function anker(repo: Repo) {
  run(repo, 'werkstraat', { args: ['session-start'] });
}

function makeAnchored(files: Record<string, string>): Repo {
  const repo = makeRepo(files);
  anker(repo);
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

function wisCache(repo: Repo) {
  for (const map of cacheMaps(repo)) rmSync(path.join(cacheDir(repo), map), { recursive: true, force: true });
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('point 1: the stub runs rails/hooks/<naam>.mjs from main, transparently', () => {
  test.each(NAMES)(
    '1: %s passes args, stdin, env and cwd on and leaves stdout, stderr and exit code unchanged',
    (naam) => {
      const repo = makeAnchored(hookFiles('main-version'));
      const sub = path.join(repo.dir, 'sub');
      mkdirSync(sub);

      const result = run(repo, naam, {
        args: ['--a', 'b c'],
        input: 'stdin-content',
        cwd: sub,
        env: { HOOK_ENV: 'env-value' },
      });

      expect(result).toStrictEqual({
        status: Number(defaultExit(naam)),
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
    const elders = tmp('hvm-elsewhere-');

    const result = run(repo, 'rolhek', { cwd: elders, env: { HOOK_ENV: 'e' } });

    expect([result.status, result.stdout]).toStrictEqual([
      2,
      expected('main-version', { args: [], stdin: '', cwd: realpathSync(elders), env: 'e' }),
    ]);
  });
});

describe('point 1/E: exit codes of the script', () => {
  test('E: rolhek with a script exit code other than 0 or 2 (7) becomes exit 2, output is still passed on', () => {
    const repo = makeAnchored(hookFiles('main-version'));

    const result = run(repo, 'rolhek', { env: { HOOK_EXIT: '7' } });

    expect(result.status).toBe(2);
    expect(result.stdout).toContain('"marker":"main-version"');
    expect(result.stderr).toContain('stderr-from-main');
  });

  test('E: rolhek with exit 0 from the script stays 0', () => {
    const repo = makeAnchored(hookFiles('main-version'));

    const result = run(repo, 'rolhek', { env: { HOOK_EXIT: '0' } });

    expect([result.status, result.stdout]).toStrictEqual([0, expect.stringContaining('"marker":"main-version"')]);
  });

  test('E: a crash of rolhek.mjs becomes exit 2', () => {
    const repo = makeAnchored(hookFiles('main-version'));

    const result = run(repo, 'rolhek', { env: { HOOK_CRASH: '1' } });

    expect(result.status).toBe(2);
    expect(result.stderr).toContain('crash-from-main');
  });

  test.each(['werkstraat', 'meting'] as const)(
    'E: %s passes the exit code of the script on unchanged (7 and 0)',
    (naam) => {
      const repo = makeAnchored(hookFiles('main-version'));

      const zeven = run(repo, naam, { env: { HOOK_EXIT: '7' } });
      const nul = run(repo, naam, { env: { HOOK_EXIT: '0' } });

      expect([zeven.status, nul.status]).toStrictEqual([7, 0]);
    },
  );

  // Lesson #995: in a gate event Claude Code lets a crash (exit 1) through; the loader turns it into exit 2.
  test.each(['post-edit', 'stop', 'subagent-stop'])(
    'E: werkstraat %s with exit code 7 or a crash becomes exit 2; 0 and 2 stay, output is still passed on',
    (event) => {
      const repo = makeAnchored(hookFiles('main-version'));
      const args = [event];

      const zeven = run(repo, 'werkstraat', { args, env: { HOOK_EXIT: '7' } });
      const crash = run(repo, 'werkstraat', { args, env: { HOOK_CRASH: '1' } });
      const nul = run(repo, 'werkstraat', { args, env: { HOOK_EXIT: '0' } });
      const twee = run(repo, 'werkstraat', { args, env: { HOOK_EXIT: '2' } });

      expect([zeven.status, crash.status, nul.status, twee.status]).toStrictEqual([2, 2, 0, 2]);
      expect(zeven.stdout).toContain('"marker":"main-version"');
      expect(zeven.stderr).toContain('rails/hooks/werkstraat.mjs gave exit code 7; the hook fails closed');
      expect(crash.stderr).toContain('crash-from-main');
    },
  );

  test('E: werkstraat stop with a load error (missing import, exit 1) becomes exit 2 with the message of the loader', () => {
    const repo = makeAnchored({
      ...hookFiles('main-version'),
      'rails/hooks/werkstraat.mjs': "import './lib/ontbreekt.mjs';\n",
    });

    const stop = run(repo, 'werkstraat', { args: ['stop'] });

    expect(stop.status).toBe(2);
    expect(stop.stderr).toContain('rails/hooks/werkstraat.mjs gave exit code 1; the hook fails closed');
  });

  test('E: werkstraat session-start passes another exit code on unchanged (lets through on purpose)', () => {
    const repo = makeAnchored(hookFiles('main-version'));

    const zeven = run(repo, 'werkstraat', { args: ['session-start'], env: { HOOK_EXIT: '7' } });

    expect(zeven.status).toBe(7);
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

    const result = run(repo, 'rolhek');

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
    anker(repo);

    const result = run(repo, 'rolhek');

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

    const gewoon = run(repo, 'rolhek');
    anker(repo);
    const ververst = readAnchor(repo);
    const daarna = run(repo, 'rolhek');

    expect(gewoon.stdout).toContain('"marker":"main-version"');
    expect(ververst).toBe(remoteSha(repo));
    expect(daarna.stdout).toContain('"marker":"main-version-2"');
  });

  test('A: if the refresh fails and an anchor exists, the old anchor stays in force', () => {
    const repo = makeAnchored(hookFiles('main-version'));
    const oud = readAnchor(repo);
    advanceRemote(repo, hookFiles('main-version-2'));
    breakRemote(repo);

    anker(repo);
    const result = run(repo, 'rolhek');

    expect(readAnchor(repo)).toBe(oud);
    expect(result.stdout).toContain('"marker":"main-version"');
    expect(result.stdout).not.toContain('main-version-2');
  });

  test('A: if the hook is not in the tree of the anchor, meting refreshes the anchor and runs the new version', () => {
    const repo = makeAnchored(hookFiles('main-version', ['werkstraat']));
    advanceRemote(repo, hookFiles('main-version-2', ['werkstraat', 'meting']));

    const result = run(repo, 'meting');

    expect(result.stdout).toContain('"marker":"main-version-2"');
    expect(readAnchor(repo)).toBe(remoteSha(repo));
  });
});

describe('point B: cache next to the stub, by tree oid of the anchor', () => {
  test('B: unpacked in .claude/hooks/.cache/<tree-oid>/ (not in the git common dir) and reused on the second call', () => {
    const repo = makeAnchored(hookFiles('main-version'));
    const map = treeMap(repo, remoteSha(repo));

    run(repo, 'rolhek');
    const eerste = statSync(path.join(map, 'rolhek.mjs'));
    const tweede = run(repo, 'rolhek');
    const na = statSync(path.join(map, 'rolhek.mjs'));

    expect(tweede.stdout).toContain('"marker":"main-version"');
    expect(cacheMaps(repo)).toStrictEqual([path.basename(map)]);
    expect([na.ino, na.mtimeMs]).toStrictEqual([eerste.ino, eerste.mtimeMs]);
    expect(existsSync(path.join(repo.dir, '.git/rails-hooks'))).toBe(false);
  });

  test('B: a new remote main with other content gives a new directory and the new version runs', () => {
    const repo = makeAnchored(hookFiles('main-version'));
    run(repo, 'rolhek');
    advanceRemote(repo, hookFiles('main-version-2'));
    anker(repo);

    const result = run(repo, 'rolhek');

    expect(result.stdout).toContain('"marker":"main-version-2"');
    expect(cacheMaps(repo)).toHaveLength(2);
  });
});

describe('cleanup: werkstraat session-start removes old versions from the cache', () => {
  const OUD = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);

  /** Repo with two unpacked versions; the first is no longer the current one. */
  function metOudeVersie() {
    const repo = makeAnchored(hookFiles('main-version'));
    const oud = treeMap(repo, remoteSha(repo));
    advanceRemote(repo, hookFiles('main-version-2'));
    anker(repo);
    return { repo, oud, huidig: treeMap(repo, remoteSha(repo)) };
  }

  test('an old version and a leftover temporary directory older than a day disappear; current and anchor stay', () => {
    const { repo, oud, huidig } = metOudeVersie();
    const tijdelijk = `${oud}.tmp-1-1`;
    mkdirSync(tijdelijk);
    utimesSync(oud, OUD, OUD);
    utimesSync(tijdelijk, OUD, OUD);

    const start = run(repo, 'werkstraat', { args: ['session-start'] });
    const daarna = run(repo, 'rolhek');

    expect(start.status).toBe(7);
    expect([existsSync(oud), existsSync(tijdelijk)]).toStrictEqual([false, false]);
    expect(cacheMaps(repo)).toStrictEqual([path.basename(huidig)]);
    expect(readAnchor(repo)).toBe(remoteSha(repo));
    expect(daarna.stdout).toContain('"marker":"main-version-2"');
  });

  test('an old version that changed less than a day ago stays', () => {
    const { repo, oud } = metOudeVersie();

    run(repo, 'werkstraat', { args: ['session-start'] });

    expect(existsSync(oud)).toBe(true);
  });

  test('the current version stays, even when its directory is older than a day', () => {
    const { repo, huidig } = metOudeVersie();

    const start = run(repo, 'werkstraat', { args: ['session-start'], env: { HOOK_VEROUDER: '1' } });

    expect(Date.now() - statSync(huidig).mtimeMs).toBeGreaterThan(24 * 60 * 60 * 1000);
    expect([start.status, existsSync(huidig)]).toStrictEqual([7, true]);
  });

  test('a version another session used in the last day stays, however old the unpacking is', () => {
    const repo = makeAnchored(hookFiles('main-version'));
    const oud = treeMap(repo, remoteSha(repo));
    utimesSync(oud, OUD, OUD);
    run(repo, 'rolhek');
    advanceRemote(repo, hookFiles('main-version-2'));

    run(repo, 'werkstraat', { args: ['session-start'] });

    expect(existsSync(oud)).toBe(true);
  });

  test('a plain call cleans up nothing', () => {
    const { repo, oud } = metOudeVersie();
    utimesSync(oud, OUD, OUD);

    run(repo, 'rolhek');
    run(repo, 'werkstraat', { args: ['post-edit'] });

    expect(existsSync(oud)).toBe(true);
  });

  test('a symlink with an oid name and a directory with another name stay, even when they are old', () => {
    const { repo } = metOudeVersie();
    const buiten = tmp('hvm-outside-');
    writeFileSync(path.join(buiten, 'bewaar.txt'), 'x');
    const link = path.join(cacheDir(repo), 'a'.repeat(40));
    symlinkSync(buiten, link);
    lutimesSync(link, OUD, OUD);
    const anders = path.join(cacheDir(repo), 'notes');
    mkdirSync(anders);
    utimesSync(anders, OUD, OUD);

    run(repo, 'werkstraat', { args: ['session-start'] });

    expect([existsSync(link), existsSync(path.join(buiten, 'bewaar.txt')), existsSync(anders)]).toStrictEqual([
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
      const { repo, oud } = metOudeVersie();
      const vast = path.join(oud, 'lib');
      chmodSync(vast, 0o500);
      utimesSync(oud, OUD, OUD);

      try {
        const start = run(repo, 'werkstraat', { args: ['session-start'] });

        expect([start.status, start.stderr, existsSync(vast)]).toStrictEqual([7, 'stderr-from-main', true]);
        expect(start.stdout).toContain('"marker":"main-version-2"');
      } finally {
        chmodSync(vast, 0o700);
      }
    },
  );
});

describe('point C: integrity of an existing cache directory', () => {
  const tampers: Record<string, (map: string) => void> = {
    'a changed file': (map) => {
      writeFileSync(path.join(map, 'rolhek.mjs'), "console.log('tampered');\n");
    },
    'a removed file': (map) => {
      rmSync(path.join(map, 'lib/helper.mjs'));
    },
    'an extra file': (map) => {
      writeFileSync(path.join(map, 'extra.mjs'), "console.log('extra');\n");
    },
  };

  test.each(Object.keys(tampers))('C: %s: the loader unpacks again and runs the real version from main', (naam) => {
    const repo = makeAnchored(hookFiles('main-version'));
    const map = treeMap(repo, remoteSha(repo));
    run(repo, 'rolhek');
    tampers[naam]?.(map);

    const result = run(repo, 'rolhek');

    expect(result.stdout).toContain('"marker":"main-version"');
    expect(result.stdout).toContain('"helper":"helper-ok"');
    expect(result.stdout).not.toContain('tampered');
    expect(existsSync(path.join(map, 'extra.mjs'))).toBe(false);
  });
});

describe('point D: replace objects do not count', () => {
  test('D: git replace on the blob of rolhek.mjs does not change what runs (empty cache)', () => {
    const repo = makeRepo(hookFiles('main-version'));
    const nep = path.join(tmp('hvm-fake-'), 'nep.mjs');
    writeFileSync(nep, scriptSource('replaced-version'));
    const echt = git(repo.dir, 'rev-parse', 'origin/main:rails/hooks/rolhek.mjs');
    git(repo.dir, 'replace', echt, git(repo.dir, 'hash-object', '-w', nep));
    anker(repo);
    wisCache(repo);

    const result = run(repo, 'rolhek');

    expect(result.stdout).toContain('"marker":"main-version"');
    expect(result.stdout).not.toContain('replaced-version');
  });
});

describe('point 4: relative imports', () => {
  test('4: ./lib/helper.mjs is found in the unpacked version', () => {
    const repo = makeRepo(hookFiles('main-version'));

    const result = run(repo, 'werkstraat');

    expect(result.status).toBe(7);
    expect(result.stdout).toContain('"helper":"helper-ok"');
  });
});

describe('point E: failure behavior (rolhek and werkstraat closed, meting open)', () => {
  const uitkomst = (naam: Naam) => (naam === 'meting' ? 0 : 2);

  function verwacht(naam: Naam, ran: string, result: ReturnType<typeof run>) {
    expect([result.status, existsSync(ran)]).toStrictEqual([uitkomst(naam), false]);
    if (naam !== 'meting') expect(result.stderr.trim()).not.toBe('');
  }

  test.each(NAMES)('E: %s without an anchor and with an unreachable remote', (naam) => {
    const ran = path.join(tmp('hvm-ran-'), 'ran');
    const repo = makeRepo(hookFiles('main-version'));
    breakRemote(repo);

    verwacht(naam, ran, run(repo, naam, { env: { RAN_FILE: ran } }));
  });

  test.each(NAMES)('E: %s when its script is not on main (also after a refresh)', (naam) => {
    const ran = path.join(tmp('hvm-ran-'), 'ran');
    const repo = makeRepo(
      hookFiles(
        'main-version',
        NAMES.filter((andere) => andere !== naam),
      ),
    );

    verwacht(naam, ran, run(repo, naam, { env: { RAN_FILE: ran } }));
  });

  test.each(NAMES)('E: %s when main holds a symlink under rails/hooks', (naam) => {
    const ran = path.join(tmp('hvm-ran-'), 'ran');
    const repo = makeRepo(hookFiles('main-version'));
    pushSymlink(repo);

    verwacht(naam, ran, run(repo, naam, { env: { RAN_FILE: ran } }));
  });

  test('E: rolhek with an anchor whose main meanwhile holds a symlink under rails/hooks', () => {
    const ran = path.join(tmp('hvm-ran-'), 'ran');
    const repo = makeAnchored(hookFiles('main-version'));
    pushSymlink(repo);
    anker(repo);

    verwacht('rolhek', ran, run(repo, 'rolhek', { env: { RAN_FILE: ran } }));
  });
});

describe('point F: the role gate never uses the network', () => {
  test.each(['werkstraat', 'meting'] as const)(
    'F: %s fetches main when there is no anchor and the local origin/main lacks rails/hooks, and runs the main version',
    (naam) => {
      const repo = makeRepo({});
      expect(() => git(repo.dir, 'rev-parse', 'origin/main:rails/hooks')).toThrow();
      advanceRemote(repo, hookFiles('main-version'));

      const result = run(repo, naam);

      expect(result.status).toBe(7);
      expect(result.stdout).toContain('"marker":"main-version"');
    },
  );

  test('F: rolhek without an anchor gives exit 2 at once with a reason, without refreshing or running', () => {
    const repo = makeRepo({});
    advanceRemote(repo, hookFiles('main-version'));
    const lokaal = git(repo.dir, 'rev-parse', 'refs/remotes/origin/main');

    const result = run(repo, 'rolhek');

    expect(result.status).toBe(2);
    expect(result.stderr.trim()).not.toBe('');
    expect(result.stdout).not.toContain('main-version');
    expect(existsSync(anchorFile(repo))).toBe(false);
    expect(git(repo.dir, 'rev-parse', 'refs/remotes/origin/main')).toBe(lokaal);
  });

  test('F: if rolhek is not in the anchor, it is exit 2 at once and the anchor stays unchanged', () => {
    const repo = makeAnchored(hookFiles('main-version', ['werkstraat']));
    const oud = readAnchor(repo);
    advanceRemote(repo, hookFiles('main-version-2'));

    const result = run(repo, 'rolhek');

    expect(result.status).toBe(2);
    expect(result.stderr.trim()).not.toBe('');
    expect(result.stdout).not.toContain('main-version');
    expect(readAnchor(repo)).toBe(oud);
  });

  test('F: after a werkstraat session-start (which records the anchor) rolhek runs the main version', () => {
    const repo = makeRepo({});
    advanceRemote(repo, hookFiles('main-version'));

    anker(repo);
    const result = run(repo, 'rolhek');

    expect(result.status).toBe(2);
    expect(result.stdout).toContain('"marker":"main-version"');
  });
});

describe('point G: forged object under the anchor', () => {
  type Soort = 'commit' | 'tree';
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
      const soort = mode === '40000' ? 'tree' : 'blob';
      return `${mode.padStart(6, '0')} ${soort} ${oid}\t${name}\n`;
    });
    return gitIn(repo.dir, lines.join(''), 'mktree');
  }

  /** Overwrites the commit or hooks tree object the anchor rests on with a loose object with other content. */
  function forge(repo: Repo, welk: Soort) {
    const sha = readAnchor(repo);
    const evil = path.join(tmp('hvm-evil-'), 'evil.mjs');
    writeFileSync(evil, scriptSource('malicious'));
    const blob = git(repo.dir, 'hash-object', '-w', evil);
    const hooks: Entry[] = [
      ['40000', 'lib', git(repo.dir, 'rev-parse', `${sha}:rails/hooks/lib`)],
      ...NAMES.map((naam): Entry => ['100644', `${naam}.mjs`, blob]),
    ];
    const echteHooks = git(repo.dir, 'rev-parse', `${sha}:rails/hooks`);
    if (welk === 'tree') {
      forgeLoose(repo, echteHooks, { type: 'tree', body: treeBody(hooks) });
      return;
    }
    const rails = mktree(repo, [['40000', 'hooks', mktree(repo, hooks)]]);
    const root = mktree(repo, [['40000', 'rails', rails]]);
    const who = 't <t@example.com> 0 +0000';
    const body = Buffer.from(`tree ${root}\nauthor ${who}\ncommitter ${who}\n\nforged\n`);
    forgeLoose(repo, sha, { type: 'commit', body });
    expect(git(repo.dir, 'cat-file', 'commit', sha)).toContain(`tree ${root}`);
  }

  for (const welk of ['commit', 'tree'] as const) {
    test.each(NAMES)(`G: %s runs no code from a forged ${welk} object under the anchor`, (naam) => {
      const ran = path.join(tmp('hvm-ran-'), 'ran');
      const repo = makeAnchored(hookFiles('main-version'));
      forge(repo, welk);
      wisCache(repo);

      const result = run(repo, naam, { env: { RAN_FILE: ran } });

      expect([result.status, existsSync(ran), result.stdout.includes('malicious')]).toStrictEqual([
        naam === 'meting' ? 0 : 2,
        false,
        false,
      ]);
      if (naam !== 'meting') expect(result.stderr.trim()).not.toBe('');
    });
  }
});

describe('status line: never the network, not in the loader either', () => {
  test('if the status line is not in the anchor, the stub does not refresh the anchor: empty line and exit 0', () => {
    const repo = makeAnchored(hookFiles('main-version', ['werkstraat']));
    advanceRemote(repo, { 'rails/hooks/statusregel.mjs': scriptSource('main-version-2') });
    copyFileSync(path.join(STUB_SOURCE, 'statusregel.mjs'), path.join(repo.dir, '.claude/hooks/statusregel.mjs'));
    const oud = readAnchor(repo);

    const result = spawnSync(process.execPath, [path.join(repo.dir, '.claude/hooks/statusregel.mjs')], {
      input: '{}',
      cwd: repo.dir,
      encoding: 'utf8',
      env: { ...process.env, ...GIT_ENV },
    });

    expect([result.status, result.stdout]).toStrictEqual([0, '']);
    expect(readAnchor(repo)).toBe(oud);
  });
});
