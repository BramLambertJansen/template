import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { expectAbsent } from '../support/absence.ts';
import { makeGateRepo, RATCHET, cleanUpRepos } from './repo-kit.ts';

// Spec gate-basis (docs/template/specs/gate-basis.md), tests before the build. One shared comparison base for gates:
//   scripts/kit/basis.mjs  comparisonBase(root, base = 'refs/remotes/origin/main')
//     → { basis: string | null, opMain: boolean, fout: string | null }
// The module is loaded dynamically: if it is missing, every test fails on an assertion with a clear message, not on an
// import error. Temporary git repos per state from the table in "Ontwerp" of the spec; no mocks.
const ROOT = path.resolve(import.meta.dirname, '../..');
const BASE_MODULE = path.join(ROOT, 'scripts/kit/basis.mjs');

interface Outcome {
  baseRef: string | null;
  opMain: boolean;
  error: string | null;
}
type Compare = (root: string, base?: string) => Outcome;

const dirs: string[] = [];
beforeEach(() => {
  vi.stubEnv('GITHUB_ACTIONS', '');
});
afterEach(() => {
  vi.unstubAllEnvs();
  cleanUpRepos();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** Loads scripts/kit/basis.mjs; a missing module or function is a failed assertion. */
async function loadBase(): Promise<Compare> {
  expect(existsSync(BASE_MODULE), 'scripts/kit/basis.mjs does not exist: the build follows (spec gate-basis)').toBe(
    true,
  );
  const mod = unsafeCast<Record<string, unknown>>(
    await import(pathToFileURL(BASE_MODULE).href),
    'dynamic import; the shape is in Vergelijk',
  );
  expect(typeof mod['vergelijkingsbasis'], 'basis.mjs does not export vergelijkingsbasis').toBe('function');
  return unsafeCast<Compare>(mod['vergelijkingsbasis'], 'shape checked above (spec gate-basis, Ontwerp)');
}

async function compare(dir: string, base?: string): Promise<Outcome> {
  const fn = await loadBase();
  return base === undefined ? fn(dir) : fn(dir, base);
}

/** A module of the kit, dynamic and with its own shape, so the test compiles before and after the build. */
async function loadKit(name: string): Promise<Record<string, unknown>> {
  return unsafeCast<Record<string, unknown>>(
    await import(pathToFileURL(path.join(ROOT, 'scripts/kit', name)).href),
    'dynamic import of a kit module; the test checks the export it uses itself',
  );
}

function git(cwd: string, ...args: string[]): string {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
  expect(r.status, `git ${args.join(' ')}: ${r.stderr}`).toBe(0);
  return r.stdout.trim();
}

function write(dir: string, files: Record<string, string>): void {
  for (const [filePath, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, filePath)), { recursive: true });
    writeFileSync(path.join(dir, filePath), content);
  }
}

function temporaryDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'gate-basis-'));
  dirs.push(dir);
  return dir;
}

/** An empty repo with `main`; no commit yet and no `origin/main` yet. */
function newRepo(): string {
  const dir = temporaryDir();
  git(dir, 'init', '-q', '-b', 'main');
  return dir;
}

/** A commit with one file; returns the sha. */
function commit(dir: string, name: string, content = `${name}\n`): string {
  write(dir, { [name]: content });
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', `add ${name}`);
  return git(dir, 'rev-parse', 'HEAD');
}

const putOrigin = (dir: string, ref = 'HEAD') => git(dir, 'update-ref', 'refs/remotes/origin/main', ref);

/** HEAD is on `origin/main` with `aantal` commits and a clean worktree; returns the shas, oldest first. */
function opMain(count: number): { dir: string; shas: string[] } {
  const dir = newRepo();
  const shas = Array.from({ length: count }, (_x, i) => commit(dir, `f${String(i + 1)}.txt`));
  putOrigin(dir);
  return { dir, shas };
}

/** A shallow clone (`git clone --depth 1`) of a source repo with two commits on main. */
function shallowClone(): string {
  const { dir: source } = opMain(2);
  const parent = temporaryDir();
  git(parent, 'clone', '-q', '--depth', '1', `file://${source}`, 'clone');
  const clone = path.join(parent, 'clone');
  expect(git(clone, 'rev-parse', '--is-shallow-repository')).toBe('true');
  return clone;
}

const FETCH = 'fetch it with git fetch origin main (in CI: fetch-depth: 0)';
const WITHOUT_ORIGIN = `no base: origin/main is missing or has no merge-base with HEAD; ${FETCH}`;
const SHALLOW =
  'no base: the clone is shallow and HEAD^1 is missing; fetch the history with git fetch --unshallow origin (in CI: fetch-depth: 0)';

describe('gate-basis/AC-1: a branch with its own commits compares with the merge base', { timeout: 60_000 }, () => {
  function branchWithOwnCommit(): { dir: string; mergeBase: string; head: string } {
    const { dir, shas } = opMain(2);
    git(dir, 'switch', '-q', '-c', 'work');
    const head = commit(dir, 'eigen.txt');
    return { dir, mergeBase: shas[1] ?? '', head };
  }

  test('gate-basis/AC-1: basis is the merge base, opMain false and fout null', async () => {
    const { dir, mergeBase, head } = branchWithOwnCommit();
    expect(mergeBase).not.toBe(head);
    expect(await compare(dir)).toStrictEqual({ baseRef: mergeBase, opMain: false, error: null });
  });

  test('gate-basis/AC-1: an explicit base (branch name) gives the same outcome', async () => {
    const { dir, mergeBase } = branchWithOwnCommit();
    expect(await compare(dir, 'main')).toStrictEqual({ baseRef: mergeBase, opMain: false, error: null });
  });

  test('gate-basis/AC-1: with an uncommitted change (modified, staged or new) nothing differs', async () => {
    const { dir, mergeBase } = branchWithOwnCommit();
    const expected = { baseRef: mergeBase, opMain: false, error: null };
    write(dir, { 'eigen.txt': 'changed\n' });
    expect(await compare(dir)).toStrictEqual(expected);
    git(dir, 'add', 'eigen.txt');
    expect(await compare(dir)).toStrictEqual(expected);
    write(dir, { 'los.txt': 'untracked\n' });
    expect(await compare(dir)).toStrictEqual(expected);
  });

  test('gate-basis/AC-1: a branch without its own commits but behind main gets the merge base, not the tip of main', async () => {
    const { dir, shas } = opMain(2);
    git(dir, 'switch', '-q', '-c', 'work');
    commit(dir, 'eigen.txt');
    git(dir, 'switch', '-q', 'main');
    const tip = commit(dir, 'main-door.txt');
    putOrigin(dir);
    git(dir, 'switch', '-q', 'work');
    const out = await compare(dir);
    expect(out.baseRef).toBe(shas[1]);
    expect(out.baseRef).not.toBe(tip);
    expect(out.opMain).toBe(false);
  });
});

describe('gate-basis/AC-2: on main the base is the first parent of HEAD', { timeout: 60_000 }, () => {
  test('gate-basis/AC-2: HEAD equal to origin/main with two commits and a clean worktree gives HEAD^1 and opMain true', async () => {
    const { dir, shas } = opMain(2);
    expect(await compare(dir)).toStrictEqual({ baseRef: shas[0], opMain: true, error: null });
  });

  test('gate-basis/AC-2: an untracked file also keeps the worktree clean for the tracked files', async () => {
    const { dir, shas } = opMain(2);
    write(dir, { 'los.txt': 'untracked\n' });
    expect(await compare(dir)).toStrictEqual({ baseRef: shas[0], opMain: true, error: null });
  });

  test('gate-basis/AC-2: HEAD an ancestor of origin/main (repeated run) also gives the first parent of HEAD', async () => {
    const { dir, shas } = opMain(3);
    git(dir, 'checkout', '-q', '--detach', shas[1] ?? '');
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(shas[1]);
    expect(await compare(dir)).toStrictEqual({ baseRef: shas[0], opMain: true, error: null });
  });

  test('gate-basis/AC-2: a first commit (no parent, not shallow) has nothing to compare: basis null, opMain true, fout null', async () => {
    const { dir } = opMain(1);
    expect(await compare(dir)).toStrictEqual({ baseRef: null, opMain: true, error: null });
  });

  test('gate-basis/AC-2: a shallow clone (depth 1) on origin/main is red with git fetch --unshallow', async () => {
    const clone = shallowClone();
    const out = await compare(clone);
    expect(out.baseRef).toBeNull();
    expect(out.opMain).toBe(true);
    expect(out.error).toContain('git fetch --unshallow');
    expect(out.error).toBe(SHALLOW);
  });

  test('gate-basis/AC-2: a shallow clone is not red when the repo has nothing to compare anyway (one commit)', async () => {
    const { dir: source } = opMain(1);
    const parent = temporaryDir();
    git(parent, 'clone', '-q', '--depth', '1', `file://${source}`, 'clone');
    expect(await compare(path.join(parent, 'clone'))).toStrictEqual({ baseRef: null, opMain: true, error: null });
  });
});

describe('gate-basis/AC-3: a modified tracked file compares with HEAD', { timeout: 60_000 }, () => {
  test('gate-basis/AC-3: a modified tracked file gives basis HEAD and opMain false', async () => {
    const { dir, shas } = opMain(2);
    write(dir, { 'f1.txt': 'changed\n' });
    expect(await compare(dir)).toStrictEqual({ baseRef: shas[1], opMain: false, error: null });
  });

  test('gate-basis/AC-3: a staged tracked file (also a new one) gives basis HEAD and opMain false', async () => {
    const { dir, shas } = opMain(2);
    write(dir, { 'nieuw.txt': 'new\n' });
    git(dir, 'add', 'nieuw.txt');
    expect(await compare(dir)).toStrictEqual({ baseRef: shas[1], opMain: false, error: null });
  });

  test('gate-basis/AC-3: a deleted tracked file (rm, not git rm) gives basis HEAD and opMain false', async () => {
    const { dir, shas } = opMain(2);
    rmSync(path.join(dir, 'f1.txt'));
    expect(await compare(dir)).toStrictEqual({ baseRef: shas[1], opMain: false, error: null });
  });

  test('gate-basis/AC-3: a fresh branch without a commit but with a change compares with HEAD, not with the previous merge', async () => {
    const { dir, shas } = opMain(3);
    git(dir, 'switch', '-q', '-c', 'work');
    write(dir, { 'f3.txt': 'change\n' });
    const out = await compare(dir);
    expect(out.baseRef).toBe(shas[2]);
    expect(out.baseRef).not.toBe(shas[1]);
    expect(out.opMain).toBe(false);
  });

  test('gate-basis/AC-3: only an untracked file changes nothing (row 5: HEAD^1, opMain true)', async () => {
    const { dir, shas } = opMain(2);
    write(dir, { 'los.txt': 'untracked\n' });
    expect(await compare(dir)).toStrictEqual({ baseRef: shas[0], opMain: true, error: null });
  });

  test('gate-basis/AC-3: a shallow clone with a modified tracked file compares with HEAD and is not red', async () => {
    const clone = shallowClone();
    write(clone, { 'f1.txt': 'changed\n' });
    expect(await compare(clone)).toStrictEqual({
      baseRef: git(clone, 'rev-parse', 'HEAD'),
      opMain: false,
      error: null,
    });
  });
});

describe('gate-basis/AC-4: without a usable origin/main it is red with the hint', { timeout: 60_000 }, () => {
  const RED = { baseRef: null, opMain: false, error: WITHOUT_ORIGIN };

  test('gate-basis/AC-4: a repo without refs/remotes/origin/main gives fout with git fetch origin main', async () => {
    const dir = newRepo();
    commit(dir, 'a.txt');
    commit(dir, 'b.txt');
    const out = await compare(dir);
    expect(out.error).toContain('git fetch origin main');
    expect(out).toStrictEqual(RED);
  });

  test('gate-basis/AC-4: an origin/main without shared history with HEAD gives the same fout', async () => {
    const dir = newRepo();
    commit(dir, 'a.txt');
    git(dir, 'checkout', '-q', '--orphan', 'orphan');
    const foreign = commit(dir, 'vreemd.txt');
    putOrigin(dir, foreign);
    git(dir, 'checkout', '-q', 'main');
    expect(await compare(dir)).toStrictEqual(RED);
  });

  test('gate-basis/AC-4: the outcome is equal with and without GITHUB_ACTIONS=true', async () => {
    const dir = newRepo();
    commit(dir, 'a.txt');
    vi.stubEnv('GITHUB_ACTIONS', '');
    const local = await compare(dir);
    vi.stubEnv('GITHUB_ACTIONS', 'true');
    const ci = await compare(dir);
    expect(local.error).toContain('git fetch origin main');
    expect(ci).toStrictEqual(local);
  });

  test('gate-basis/AC-4: an explicit base that does not exist names its short name in the fout', async () => {
    const { dir } = opMain(2);
    const out = await compare(dir, 'refs/remotes/upstream/bestaat-niet');
    expect(out.baseRef).toBeNull();
    expect(out.error).toBe(`no base: upstream/bestaat-niet is missing or has no merge-base with HEAD; ${FETCH}`);
  });

  test('gate-basis/AC-4: a readable origin/main is no fout (control for the red cases above)', async () => {
    const { dir } = opMain(2);
    expect((await compare(dir)).error).toBeNull();
  });
});

describe('gate-basis/AC-5: without origin/main pnpm ratchet is red, locally and in CI', { timeout: 120_000 }, () => {
  const ERROR = WITHOUT_ORIGIN;
  const SHRINK_WHAT =
    'the shrink check, the fragment and changelog retention, the AC coverage and the AC text against main';
  const CHANNELS: readonly (readonly [string, string, string])[] = [
    ['check-docs (krimp)', 'docs:normen:geen-basis', SHRINK_WHAT],
    ['ac-toets', 'docs:ac-toets:geen-basis', 'ac-toets'],
    ['eslint-onderdrukkingen', 'onderdrukkingen:geen-basis', 'the ratchet on eslint-suppressions.json'],
    // The schaduw-register channel is gone with shadow mode (spec schaduwmodus-weg).
  ];

  function run(dir: string, inCi: boolean) {
    return spawnSync(process.execPath, [RATCHET], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 100_000,
      env: { ...process.env, GITHUB_ACTIONS: inCi ? 'true' : '' },
    });
  }

  test.each([
    ['locally', false],
    ['in CI (GITHUB_ACTIONS=true)', true],
  ])('gate-basis/AC-5: %s gives each channel its strict geen-basis violation with <wat>: <fout>', (_name, inCi) => {
    const dir = makeGateRepo({ withoutOrigin: true });
    const r = run(dir, inCi);
    expect(r.status).toBe(1);
    for (const [channel, key, what] of CHANNELS)
      expect(r.stderr, `${channel}: ${key}`).toContain(`✗ ${channel}: ${key}\n  ${what}: ${ERROR}`);
  });

  test('gate-basis/AC-5: no message in the ratchet still starts with "let op: geen merge-base"', () => {
    const dir = makeGateRepo({ withoutOrigin: true });
    for (const inCi of [false, true]) {
      const r = run(dir, inCi);
      expectAbsent(`${r.stdout}\n${r.stderr}`, /let op: geen merge-base/, {
        recognizes: [
          'let op: geen merge-base met origin/main; ac-toets toetst niets',
          'ac-toets: let op: geen merge-base',
        ],
        allows: [WITHOUT_ORIGIN],
      });
    }
  });

  test('gate-basis/AC-5: with origin/main there is no geen-basis violation (control for the red cases)', () => {
    const dir = makeGateRepo();
    const r = run(dir, false);
    expect(r.stderr).not.toContain('geen-basis');
    expect(r.stderr).not.toContain('no base:');
  });

  test('gate-basis/AC-5: acToetsMeldingen no longer exists in ac-toets.mjs', async () => {
    const mod = await loadKit('ac-toets.mjs');
    expect(typeof mod['acToetsUitGit']).toBe('function');
    expect(mod['acToetsMeldingen']).toBeUndefined();
  });
});

describe(
  'gate-basis/AC-6: on main the diff gates compare the last commit with its first parent',
  { timeout: 60_000 },
  () => {
    const SPEC = 'docs/template/specs/x.md';
    const ADR = 'docs/template/adr/0100-proces.md';
    const specText = (acs: string) =>
      `---\nstatus: voorstel\nnamespace: x\n---\n\n# X\n\n## Acceptatiecriteria\n\n${acs}\n\n## Testplan\n`;
    const OLD = '- **x/AC-1** — Old. Toets: `test/rails/x.test.ts`';
    const BASE_FILES = {
      'package.json': JSON.stringify({ scripts: {} }),
      'src/leeg.ts': 'export {};\n',
      [ADR]: '# 0100 — Process\n\nStatus: geaccepteerd\n',
    };

    /** HEAD on origin/main with a clean worktree; `eerste` is the commit before it, `laatste` the last commit. */
    function onMainWith(first: Record<string, string>, last: Record<string, string>): string {
      const dir = newRepo();
      write(dir, { ...BASE_FILES, ...first });
      git(dir, 'add', '-A');
      git(dir, 'commit', '-qm', 'first');
      write(dir, last);
      git(dir, 'add', '-A');
      git(dir, 'commit', '-qm', 'last');
      putOrigin(dir);
      expect(git(dir, 'status', '--porcelain', '--untracked-files=no')).toBe('');
      return dir;
    }

    async function acCheckKeys(dir: string): Promise<string[]> {
      const mod = await loadKit('ac-toets.mjs');
      const fn = unsafeCast<(root: string) => { key: string }[]>(
        mod['acToetsUitGit'],
        'acToetsUitGit(root): Violation[] (spec gate-basis: no inCi anymore)',
      );
      return fn(dir).map(({ key }) => key);
    }

    test('gate-basis/AC-6: ac-toets is red when the last commit on main adds an AC without Toets', async () => {
      const dir = onMainWith(
        { [SPEC]: specText(OLD) },
        { [SPEC]: specText(`${OLD}\n- **x/AC-2** — New, without a field.`) },
      );
      expect(await acCheckKeys(dir)).toStrictEqual([`docs:ac-toets:${SPEC}:11:AC-2`]);
    });

    test('gate-basis/AC-6: ac-toets is green when the last commit adds an AC with a valid Toets or does nothing with ACs', async () => {
      const withIt = onMainWith(
        { [SPEC]: specText(OLD) },
        { [SPEC]: specText(`${OLD}\n- **x/AC-2** — New. Toets: \`test/rails/x.test.ts\``) },
      );
      expect(await acCheckKeys(withIt)).toStrictEqual([]);
      const without = onMainWith(
        { [SPEC]: specText(`${OLD}\n- **x/AC-2** — New without a field.`) },
        { 'notities.txt': 'x\n' },
      );
      expect(await acCheckKeys(without)).toStrictEqual([]);
    });

    // REMOVED (roadmap-removed, ADR 0134): the two check:roadmap cases of AC-6, and the check:roadmap half of the next
    // test, are gone with that gate; ac-toets keeps its cases.
    test('gate-basis/AC-6: a first commit on main (nothing to compare) is green for ac-toets', async () => {
      const dir = newRepo();
      write(dir, { ...BASE_FILES, [SPEC]: specText('- **x/AC-1** — New without a field.') });
      git(dir, 'add', '-A');
      git(dir, 'commit', '-qm', 'first');
      putOrigin(dir);
      expect(await acCheckKeys(dir)).toStrictEqual([]);
    });
  },
);

describe('gate-basis/AC-10: a git error is never read as a dirty worktree', { timeout: 60_000 }, () => {
  /** HEAD on origin/main with two commits and a clean worktree, but the loose object of `HEAD^{tree}` is gone. */
  function withoutTreeObject(): string {
    const { dir } = opMain(2);
    const tree = git(dir, 'rev-parse', 'HEAD^{tree}');
    const objectPath = path.join(dir, '.git', 'objects', tree.slice(0, 2), tree.slice(2));
    expect(existsSync(objectPath), `loose object of the tree is missing: ${objectPath}`).toBe(true);
    chmodSync(objectPath, 0o600);
    rmSync(objectPath);
    return dir;
  }

  test('gate-basis/AC-10: an unreadable HEAD tree gives basis null, opMain false and a fout with the git status and stderr', async () => {
    const dir = withoutTreeObject();
    const diff = spawnSync('git', ['diff', '--quiet', 'HEAD', '--'], { cwd: dir, encoding: 'utf8' });
    expect(
      diff.status,
      `precondition: git diff --quiet HEAD must be a git error, stderr: ${diff.stderr}`,
    ).toBeGreaterThanOrEqual(128);
    expect(git(dir, 'rev-parse', 'HEAD')).not.toBe('');
    const out = await compare(dir);
    expect(out.baseRef).toBeNull();
    expect(out.opMain).toBe(false);
    expect(out.error, 'fout must name the failed command and its status').toMatch(
      /^no base: git diff --quiet HEAD failed with status \d+/,
    );
    expect(out.error, 'fout must contain the stderr of git').toContain('bad tree object HEAD');
  });
});

describe('gate-basis/AC-7: no gate calls git merge-base itself', () => {
  const GATES = [
    'ac-toets.mjs',
    // CHANGED (spec schaduwmodus-weg, gate-basis/AC-7 rewritten): schaduw.mjs is gone.
    'leesbudget.mjs',
    'onderdrukkingen.mjs',
    // REMOVED (roadmap-removed, ADR 0134): check-roadmap.mjs is gone.
    'check-migrations.mjs',
    'check-docs.mjs',
  ];
  const read = (name: string) => readFileSync(path.join(ROOT, 'scripts/kit', name), 'utf8');
  // Directly from basis.mjs, or through `baseOf` from leesbudget.mjs (which itself imports comparisonBase).
  const DIRECT = /import\s[^;]*\bvergelijkingsbasis\b[^;]*from\s+'\.\/basis\.mjs'/;
  const VIA_BASE_OF = /import\s[^;]*\bbasisVan\b[^;]*from\s+'\.\/leesbudget\.mjs'/;

  test.each(GATES)("gate-basis/AC-7: %s passes no 'merge-base' as an argument to git", (name) => {
    expect(read(name)).not.toContain("['merge-base'");
  });

  test.each(GATES)(
    'gate-basis/AC-7: %s imports vergelijkingsbasis (directly or through basisVan from leesbudget.mjs)',
    (name) => {
      const text = read(name);
      const direct = DIRECT.test(text);
      const via = name !== 'leesbudget.mjs' && VIA_BASE_OF.test(text);
      expect(direct || via, `${name} does not import vergelijkingsbasis`).toBe(true);
    },
  );

  test('gate-basis/AC-7: leesbudget.mjs imports vergelijkingsbasis itself and exports basisVan for ac-dekking and check-docs', () => {
    expect(read('leesbudget.mjs')).toMatch(DIRECT);
    expect(read('leesbudget.mjs')).toMatch(/export function basisVan\b/);
  });

  test('gate-basis/AC-7: basis.mjs is the only place with the git merge-base (and exists)', () => {
    expect(existsSync(BASE_MODULE), 'scripts/kit/basis.mjs does not exist').toBe(true);
    expect(readFileSync(BASE_MODULE, 'utf8')).toContain('merge-base');
  });
});
