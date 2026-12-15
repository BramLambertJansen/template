import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';

// docs/specs/taakmandaat-vervolg.md, B3: mandate-follow-up/AC-15 (two HOST_FILES lists stay equal), AC-16
// (compose.*.yaml as a pathspec), AC-17 and AC-24 (ignored and unsafe host files). Like runner-guard.test.ts: temporary
// repos with a docker stub; "past the guard" is observable because the stub logs every call.
const ROOT = path.join(import.meta.dirname, '../..');
const SCRIPT = readFileSync(path.join(ROOT, 'scripts/runner.sh'), 'utf8');
const AUTHORITY_MODULE = ['../../rails/hooks/lib', 'runner-authority.mjs'].join('/');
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

// --- AC-15: the two lists stay equal -------------------------------------------------------------------------------

/** The `HOST_FILES=( … )` array verbatim from runner.sh: to the closing `)`, `#` comments ignored, quotes removed. */
function hostFilesUit(script: string): string[] {
  const begin = script.indexOf('HOST_FILES=(');
  if (begin === -1) throw new Error('HOST_FILES=( missing');
  const rest = script.slice(begin + 'HOST_FILES=('.length);
  const body = rest.slice(0, rest.indexOf(')'));
  return body
    .split('\n')
    .map((regel) => regel.replace(/#.*$/, ''))
    .flatMap((regel) => regel.split(/\s+/))
    .filter((woord) => woord !== '')
    .map((woord) => woord.replace(/^(['"])(.*)\1$/, '$2'));
}

function gelijk(links: readonly string[], rechts: readonly string[]): boolean {
  return links.length === rechts.length && [...links].sort().join('\n') === [...rechts].sort().join('\n');
}

async function hostFilesVanHook(): Promise<string[]> {
  const geladen: unknown = await import(/* @vite-ignore */ AUTHORITY_MODULE);
  const lijst: unknown =
    typeof geladen === 'object' && geladen !== null ? Reflect.get(geladen, 'HOST_FILES') : undefined;
  if (!Array.isArray(lijst)) throw new Error('runner-authority.mjs does not export HOST_FILES as a list');
  const items: unknown[] = lijst;
  return items.map(String);
}

describe('mandate-follow-up/AC-15: HOST_FILES in runner.sh and in the hook are the same set', () => {
  test('the lists are equal (quotes stripped, as a set)', async () => {
    expect(gelijk(hostFilesUit(SCRIPT), await hostFilesVanHook())).toBe(true);
  });

  test('the parser reads a multi-line array with comments and quotes', () => {
    const fixture = 'HOST_FILES=(scripts \'compose.*.yaml\' # comment\n  "db/test.env" package.json)\nrest=(x)\n';
    expect(hostFilesUit(fixture)).toStrictEqual(['scripts', 'compose.*.yaml', 'db/test.env', 'package.json']);
  });

  test('a fixture with one entry missing is recognized as different', async () => {
    const zonderEen = SCRIPT.replace(/ playwright\.config\.ts/, '');
    expect(hostFilesUit(zonderEen)).not.toContain('playwright.config.ts');
    expect(gelijk(hostFilesUit(zonderEen), await hostFilesVanHook())).toBe(false);
  });
});

// --- runner.sh in temporary repos ----------------------------------------------------------------------------------

function git(cwd: string, ...args: string[]): void {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
}

function schrijf(repo: string, rel: string, text: string): void {
  mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true });
  writeFileSync(path.join(repo, rel), text);
}

function commit(repo: string, message: string): void {
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', message);
}

interface Omgeving {
  repo: string;
  stubs: string;
}

/**
 * main (= origin/main) with runner.sh, host files and `basis`; then the branch feat/x. `voorPush` changes the repo
 * before the commit.
 */
function maakRepo(voorPush: (repo: string) => void = () => undefined): Omgeving {
  const repo = mkdtempSync(path.join(tmpdir(), 'runner-hosts-'));
  const stubs = mkdtempSync(path.join(tmpdir(), 'runner-stubs-'));
  const bare = mkdtempSync(path.join(tmpdir(), 'runner-bare-'));
  dirs.push(repo, stubs, bare);
  git(repo, 'init', '-q', '-b', 'main');
  schrijf(repo, 'scripts/runner.sh', SCRIPT);
  schrijf(repo, 'scripts/x.sh', 'echo old\n');
  schrijf(repo, 'package.json', '{}\n');
  voorPush(repo);
  commit(repo, 'baseline');
  writeFileSync(path.join(stubs, 'docker'), '#!/usr/bin/env bash\necho "docker $*" >> "$STUB_DIR/log"\n');
  chmodSync(path.join(stubs, 'docker'), 0o755);
  writeFileSync(path.join(stubs, 'log'), '');
  git(bare, 'init', '-q', '--bare', '-b', 'main');
  git(repo, 'remote', 'add', 'origin', bare);
  git(repo, 'push', '-q', 'origin', 'main');
  git(repo, 'fetch', '-q', 'origin');
  git(repo, 'checkout', '-q', '-b', 'feat/x');
  return { repo, stubs };
}

interface Uitkomst {
  status: number | null;
  stderr: string;
  reachedDocker: boolean;
}

function run(omgeving: Omgeving, opties: { ci?: boolean; flag?: string; cwd?: string } = {}): Uitkomst {
  const cwd = opties.cwd ?? omgeving.repo;
  const result = spawnSync('bash', ['scripts/runner.sh', 'ui', ...(opties.flag === undefined ? [] : [opties.flag])], {
    cwd,
    encoding: 'utf8',
    env: {
      HOME: omgeving.stubs,
      TMPDIR: tmpdir(),
      PATH: `${omgeving.stubs}:/usr/bin:/bin`,
      STUB_DIR: omgeving.stubs,
      PWD: cwd,
      ...GIT_ENV,
      ...(opties.ci === true ? { CI: 'true' } : {}),
    },
  });
  const reachedDocker = readFileSync(path.join(omgeving.stubs, 'log'), 'utf8').length > 0;
  return { status: result.status, stderr: result.stderr, reachedDocker };
}

const STOPT = { status: 1, reachedDocker: false };
const MODI = [
  ['local', false],
  ['with CI=true', true],
] as const;

describe('mandate-follow-up/AC-16: a removed compose.<x>.yaml does not drop out of the comparison', () => {
  test('compose.a.yaml removed relative to the merge-base: stops before docker with "differ from origin/main (merge-base)" and D line', () => {
    const omgeving = maakRepo((repo) => {
      schrijf(repo, 'compose.a.yaml', 'services: {}\n');
      schrijf(repo, 'compose.b.yaml', 'services: {}\n');
    });
    git(omgeving.repo, 'rm', '-q', 'compose.a.yaml');
    commit(omgeving.repo, 'remove compose.a.yaml');

    const resultaat = run(omgeving);

    expect({ status: resultaat.status, reachedDocker: resultaat.reachedDocker }).toStrictEqual(STOPT);
    expect(resultaat.stderr).toContain('differ from origin/main (merge-base)');
    expect(resultaat.stderr).toContain('D\tcompose.a.yaml');
  });
});

describe.each(MODI)('mandate-follow-up/AC-17: ignored and unsafe host files, %s', (_naam, ci) => {
  test('(a) an ignored file under a host path: stops with the literal message', () => {
    const omgeving = maakRepo((repo) => {
      schrijf(repo, '.gitignore', '*.log\n');
    });
    schrijf(omgeving.repo, 'scripts/x.log', 'ignored\n');

    const resultaat = run(omgeving, { ci });

    expect({ status: resultaat.status, reachedDocker: resultaat.reachedDocker }).toStrictEqual(STOPT);
    expect(resultaat.stderr).toContain('✗ Ignored files in host paths; the host would use them unseen:');
    expect(resultaat.stderr).toContain('scripts/x.log');
    expect(resultaat.stderr).toContain('  → remove them or use the disposable CI (ADR 0044 point 6).');
  });

  test('(b) a host file committed in the base that is a symlink: stops with the literal message', () => {
    const omgeving = maakRepo((repo) => {
      symlinkSync('elders.sh', path.join(repo, 'scripts/link.sh'));
    });

    const resultaat = run(omgeving, { ci });

    expect({ status: resultaat.status, reachedDocker: resultaat.reachedDocker }).toStrictEqual(STOPT);
    expect(resultaat.stderr).toContain('✗ Host path is a symlink or not a safe path: scripts/link.sh');
    expect(resultaat.stderr).toContain('  → use the disposable CI (ADR 0044 point 6); no agent override.');
  });
});

describe('mandate-follow-up/AC-17: owner override keeps the read boundary of the runner', () => {
  test('an override for changed host code allows no symlink in the input', () => {
    const omgeving = maakRepo((repo) => {
      schrijf(repo, '.gitignore', '*.log\n');
      symlinkSync('elders.sh', path.join(repo, 'scripts/link.sh'));
    });
    schrijf(omgeving.repo, 'scripts/x.log', 'ignored\n');

    const resultaat = run(omgeving, { flag: '--sta-wijzigingen-toe' });

    expect({ status: resultaat.status, reachedDocker: resultaat.reachedDocker }).toStrictEqual({
      status: 1,
      reachedDocker: false,
    });
    expect(resultaat.stderr).toContain('symlink');
  });
});

describe.each(MODI)(
  'mandate-follow-up/AC-24: path outside the safe alphabet and a repository via a symlink, %s',
  (_naam, ci) => {
    test('a host file with a space in the name: stops with "Host path is a symlink or not a safe path"', () => {
      const omgeving = maakRepo((repo) => {
        schrijf(repo, 'scripts/a b.sh', 'echo\n');
      });

      const resultaat = run(omgeving, { ci });

      expect({ status: resultaat.status, reachedDocker: resultaat.reachedDocker }).toStrictEqual(STOPT);
      expect(resultaat.stderr).toContain('Host path is a symlink or not a safe path');
    });

    test('the repository is called via a symlink (pwd -P differs from $PWD): stops with the same message', () => {
      const omgeving = maakRepo();
      const buiten = mkdtempSync(path.join(tmpdir(), 'runner-link-'));
      dirs.push(buiten);
      const link = path.join(buiten, 'repo-link');
      symlinkSync(omgeving.repo, link);

      const resultaat = run(omgeving, { ci, cwd: link });

      expect({ status: resultaat.status, reachedDocker: resultaat.reachedDocker }).toStrictEqual(STOPT);
      expect(resultaat.stderr).toContain('Host path is a symlink or not a safe path');
    });
  },
);
