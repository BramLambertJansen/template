import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { expectAbsent } from '../support/absence.ts';
import { maakRepo, RATCHET, ruimOp } from './repo-kit.ts';

// Spec gate-basis (docs/template/specs/gate-basis.md), tests before the build. One shared comparison base for gates:
//   scripts/kit/basis.mjs  vergelijkingsbasis(root, base = 'refs/remotes/origin/main')
//     → { basis: string | null, opMain: boolean, fout: string | null }
// The module is loaded dynamically: if it is missing, every test fails on an assertion with a clear message, not on an
// import error. Temporary git repos per state from the table in "Ontwerp" of the spec; no mocks.
const ROOT = path.resolve(import.meta.dirname, '../..');
const BASIS_MODULE = path.join(ROOT, 'scripts/kit/basis.mjs');

interface Uitkomst {
  basis: string | null;
  opMain: boolean;
  fout: string | null;
}
type Vergelijk = (root: string, base?: string) => Uitkomst;

const dirs: string[] = [];
beforeEach(() => {
  vi.stubEnv('GITHUB_ACTIONS', '');
});
afterEach(() => {
  vi.unstubAllEnvs();
  ruimOp();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** Loads scripts/kit/basis.mjs; a missing module or function is a failed assertion. */
async function laadBasis(): Promise<Vergelijk> {
  expect(existsSync(BASIS_MODULE), 'scripts/kit/basis.mjs does not exist: the build follows (spec gate-basis)').toBe(
    true,
  );
  const mod = unsafeCast<Record<string, unknown>>(
    await import(pathToFileURL(BASIS_MODULE).href),
    'dynamic import; the shape is in Vergelijk',
  );
  expect(typeof mod['vergelijkingsbasis'], 'basis.mjs does not export vergelijkingsbasis').toBe('function');
  return unsafeCast<Vergelijk>(mod['vergelijkingsbasis'], 'shape checked above (spec gate-basis, Ontwerp)');
}

async function vergelijk(dir: string, base?: string): Promise<Uitkomst> {
  const functie = await laadBasis();
  return base === undefined ? functie(dir) : functie(dir, base);
}

/** A module of the kit, dynamic and with its own shape, so the test compiles before and after the build. */
async function laadKit(naam: string): Promise<Record<string, unknown>> {
  return unsafeCast<Record<string, unknown>>(
    await import(pathToFileURL(path.join(ROOT, 'scripts/kit', naam)).href),
    'dynamic import of a kit module; the test checks the export it uses itself',
  );
}

function git(cwd: string, ...args: string[]): string {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
  expect(r.status, `git ${args.join(' ')}: ${r.stderr}`).toBe(0);
  return r.stdout.trim();
}

function schrijf(dir: string, bestanden: Record<string, string>): void {
  for (const [pad, inhoud] of Object.entries(bestanden)) {
    mkdirSync(path.dirname(path.join(dir, pad)), { recursive: true });
    writeFileSync(path.join(dir, pad), inhoud);
  }
}

function tijdelijkeMap(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'gate-basis-'));
  dirs.push(dir);
  return dir;
}

/** An empty repo with `main`; no commit yet and no `origin/main` yet. */
function nieuweRepo(): string {
  const dir = tijdelijkeMap();
  git(dir, 'init', '-q', '-b', 'main');
  return dir;
}

/** A commit with one file; returns the sha. */
function commit(dir: string, naam: string, inhoud = `${naam}\n`): string {
  schrijf(dir, { [naam]: inhoud });
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', `add ${naam}`);
  return git(dir, 'rev-parse', 'HEAD');
}

const zetOrigin = (dir: string, ref = 'HEAD') => git(dir, 'update-ref', 'refs/remotes/origin/main', ref);

/** HEAD is on `origin/main` with `aantal` commits and a clean worktree; returns the shas, oldest first. */
function opMain(aantal: number): { dir: string; shas: string[] } {
  const dir = nieuweRepo();
  const shas = Array.from({ length: aantal }, (_x, i) => commit(dir, `f${String(i + 1)}.txt`));
  zetOrigin(dir);
  return { dir, shas };
}

/** A shallow clone (`git clone --depth 1`) of a source repo with two commits on main. */
function ondiepeKloon(): string {
  const { dir: bron } = opMain(2);
  const ouder = tijdelijkeMap();
  git(ouder, 'clone', '-q', '--depth', '1', `file://${bron}`, 'clone');
  const kloon = path.join(ouder, 'clone');
  expect(git(kloon, 'rev-parse', '--is-shallow-repository')).toBe('true');
  return kloon;
}

const FETCH = 'fetch it with git fetch origin main (in CI: fetch-depth: 0)';
const ZONDER_ORIGIN = `no base: origin/main is missing or has no merge-base with HEAD; ${FETCH}`;
const ONDIEP =
  'no base: the clone is shallow and HEAD^1 is missing; fetch the history with git fetch --unshallow origin (in CI: fetch-depth: 0)';

describe('gate-basis/AC-1: a branch with its own commits compares with the merge base', { timeout: 60_000 }, () => {
  function branchMetEigenCommit(): { dir: string; mergeBase: string; head: string } {
    const { dir, shas } = opMain(2);
    git(dir, 'switch', '-q', '-c', 'work');
    const head = commit(dir, 'eigen.txt');
    return { dir, mergeBase: shas[1] ?? '', head };
  }

  test('gate-basis/AC-1: basis is the merge base, opMain false and fout null', async () => {
    const { dir, mergeBase, head } = branchMetEigenCommit();
    expect(mergeBase).not.toBe(head);
    expect(await vergelijk(dir)).toStrictEqual({ basis: mergeBase, opMain: false, fout: null });
  });

  test('gate-basis/AC-1: an explicit base (branch name) gives the same outcome', async () => {
    const { dir, mergeBase } = branchMetEigenCommit();
    expect(await vergelijk(dir, 'main')).toStrictEqual({ basis: mergeBase, opMain: false, fout: null });
  });

  test('gate-basis/AC-1: with an uncommitted change (modified, staged or new) nothing differs', async () => {
    const { dir, mergeBase } = branchMetEigenCommit();
    const verwacht = { basis: mergeBase, opMain: false, fout: null };
    schrijf(dir, { 'eigen.txt': 'changed\n' });
    expect(await vergelijk(dir)).toStrictEqual(verwacht);
    git(dir, 'add', 'eigen.txt');
    expect(await vergelijk(dir)).toStrictEqual(verwacht);
    schrijf(dir, { 'los.txt': 'untracked\n' });
    expect(await vergelijk(dir)).toStrictEqual(verwacht);
  });

  test('gate-basis/AC-1: a branch without its own commits but behind main gets the merge base, not the tip of main', async () => {
    const { dir, shas } = opMain(2);
    git(dir, 'switch', '-q', '-c', 'work');
    commit(dir, 'eigen.txt');
    git(dir, 'switch', '-q', 'main');
    const tip = commit(dir, 'main-door.txt');
    zetOrigin(dir);
    git(dir, 'switch', '-q', 'work');
    const uit = await vergelijk(dir);
    expect(uit.basis).toBe(shas[1]);
    expect(uit.basis).not.toBe(tip);
    expect(uit.opMain).toBe(false);
  });
});

describe('gate-basis/AC-2: on main the base is the first parent of HEAD', { timeout: 60_000 }, () => {
  test('gate-basis/AC-2: HEAD equal to origin/main with two commits and a clean worktree gives HEAD^1 and opMain true', async () => {
    const { dir, shas } = opMain(2);
    expect(await vergelijk(dir)).toStrictEqual({ basis: shas[0], opMain: true, fout: null });
  });

  test('gate-basis/AC-2: an untracked file also keeps the worktree clean for the tracked files', async () => {
    const { dir, shas } = opMain(2);
    schrijf(dir, { 'los.txt': 'untracked\n' });
    expect(await vergelijk(dir)).toStrictEqual({ basis: shas[0], opMain: true, fout: null });
  });

  test('gate-basis/AC-2: HEAD an ancestor of origin/main (repeated run) also gives the first parent of HEAD', async () => {
    const { dir, shas } = opMain(3);
    git(dir, 'checkout', '-q', '--detach', shas[1] ?? '');
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(shas[1]);
    expect(await vergelijk(dir)).toStrictEqual({ basis: shas[0], opMain: true, fout: null });
  });

  test('gate-basis/AC-2: a first commit (no parent, not shallow) has nothing to compare: basis null, opMain true, fout null', async () => {
    const { dir } = opMain(1);
    expect(await vergelijk(dir)).toStrictEqual({ basis: null, opMain: true, fout: null });
  });

  test('gate-basis/AC-2: a shallow clone (depth 1) on origin/main is red with git fetch --unshallow', async () => {
    const kloon = ondiepeKloon();
    const uit = await vergelijk(kloon);
    expect(uit.basis).toBeNull();
    expect(uit.opMain).toBe(true);
    expect(uit.fout).toContain('git fetch --unshallow');
    expect(uit.fout).toBe(ONDIEP);
  });

  test('gate-basis/AC-2: a shallow clone is not red when the repo has nothing to compare anyway (one commit)', async () => {
    const { dir: bron } = opMain(1);
    const ouder = tijdelijkeMap();
    git(ouder, 'clone', '-q', '--depth', '1', `file://${bron}`, 'clone');
    expect(await vergelijk(path.join(ouder, 'clone'))).toStrictEqual({ basis: null, opMain: true, fout: null });
  });
});

describe('gate-basis/AC-3: a modified tracked file compares with HEAD', { timeout: 60_000 }, () => {
  test('gate-basis/AC-3: a modified tracked file gives basis HEAD and opMain false', async () => {
    const { dir, shas } = opMain(2);
    schrijf(dir, { 'f1.txt': 'changed\n' });
    expect(await vergelijk(dir)).toStrictEqual({ basis: shas[1], opMain: false, fout: null });
  });

  test('gate-basis/AC-3: a staged tracked file (also a new one) gives basis HEAD and opMain false', async () => {
    const { dir, shas } = opMain(2);
    schrijf(dir, { 'nieuw.txt': 'new\n' });
    git(dir, 'add', 'nieuw.txt');
    expect(await vergelijk(dir)).toStrictEqual({ basis: shas[1], opMain: false, fout: null });
  });

  test('gate-basis/AC-3: a deleted tracked file (rm, not git rm) gives basis HEAD and opMain false', async () => {
    const { dir, shas } = opMain(2);
    rmSync(path.join(dir, 'f1.txt'));
    expect(await vergelijk(dir)).toStrictEqual({ basis: shas[1], opMain: false, fout: null });
  });

  test('gate-basis/AC-3: a fresh branch without a commit but with a change compares with HEAD, not with the previous merge', async () => {
    const { dir, shas } = opMain(3);
    git(dir, 'switch', '-q', '-c', 'work');
    schrijf(dir, { 'f3.txt': 'change\n' });
    const uit = await vergelijk(dir);
    expect(uit.basis).toBe(shas[2]);
    expect(uit.basis).not.toBe(shas[1]);
    expect(uit.opMain).toBe(false);
  });

  test('gate-basis/AC-3: only an untracked file changes nothing (row 5: HEAD^1, opMain true)', async () => {
    const { dir, shas } = opMain(2);
    schrijf(dir, { 'los.txt': 'untracked\n' });
    expect(await vergelijk(dir)).toStrictEqual({ basis: shas[0], opMain: true, fout: null });
  });

  test('gate-basis/AC-3: a shallow clone with a modified tracked file compares with HEAD and is not red', async () => {
    const kloon = ondiepeKloon();
    schrijf(kloon, { 'f1.txt': 'changed\n' });
    expect(await vergelijk(kloon)).toStrictEqual({ basis: git(kloon, 'rev-parse', 'HEAD'), opMain: false, fout: null });
  });
});

describe('gate-basis/AC-4: without a usable origin/main it is red with the hint', { timeout: 60_000 }, () => {
  const ROOD = { basis: null, opMain: false, fout: ZONDER_ORIGIN };

  test('gate-basis/AC-4: a repo without refs/remotes/origin/main gives fout with git fetch origin main', async () => {
    const dir = nieuweRepo();
    commit(dir, 'a.txt');
    commit(dir, 'b.txt');
    const uit = await vergelijk(dir);
    expect(uit.fout).toContain('git fetch origin main');
    expect(uit).toStrictEqual(ROOD);
  });

  test('gate-basis/AC-4: an origin/main without shared history with HEAD gives the same fout', async () => {
    const dir = nieuweRepo();
    commit(dir, 'a.txt');
    git(dir, 'checkout', '-q', '--orphan', 'orphan');
    const vreemd = commit(dir, 'vreemd.txt');
    zetOrigin(dir, vreemd);
    git(dir, 'checkout', '-q', 'main');
    expect(await vergelijk(dir)).toStrictEqual(ROOD);
  });

  test('gate-basis/AC-4: the outcome is equal with and without GITHUB_ACTIONS=true', async () => {
    const dir = nieuweRepo();
    commit(dir, 'a.txt');
    vi.stubEnv('GITHUB_ACTIONS', '');
    const lokaal = await vergelijk(dir);
    vi.stubEnv('GITHUB_ACTIONS', 'true');
    const ci = await vergelijk(dir);
    expect(lokaal.fout).toContain('git fetch origin main');
    expect(ci).toStrictEqual(lokaal);
  });

  test('gate-basis/AC-4: an explicit base that does not exist names its short name in the fout', async () => {
    const { dir } = opMain(2);
    const uit = await vergelijk(dir, 'refs/remotes/upstream/bestaat-niet');
    expect(uit.basis).toBeNull();
    expect(uit.fout).toBe(`no base: upstream/bestaat-niet is missing or has no merge-base with HEAD; ${FETCH}`);
  });

  test('gate-basis/AC-4: a readable origin/main is no fout (control for the red cases above)', async () => {
    const { dir } = opMain(2);
    expect((await vergelijk(dir)).fout).toBeNull();
  });
});

describe('gate-basis/AC-5: without origin/main pnpm ratchet is red, locally and in CI', { timeout: 120_000 }, () => {
  const FOUT = ZONDER_ORIGIN;
  const KRIMP_WAT =
    'the shrink check, the fragment and changelog retention, the AC coverage and the AC text against main';
  const KANALEN: readonly (readonly [string, string, string])[] = [
    ['check-docs (krimp)', 'docs:normen:geen-basis', KRIMP_WAT],
    ['ac-toets', 'docs:ac-toets:geen-basis', 'ac-toets'],
    ['eslint-onderdrukkingen', 'onderdrukkingen:geen-basis', 'the ratchet on eslint-suppressions.json'],
    // The schaduw-register channel is gone with shadow mode (spec schaduwmodus-weg).
  ];

  function draai(dir: string, inCi: boolean) {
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
  ])('gate-basis/AC-5: %s gives each channel its strict geen-basis violation with <wat>: <fout>', (_naam, inCi) => {
    const dir = maakRepo({ zonderOrigin: true });
    const r = draai(dir, inCi);
    expect(r.status).toBe(1);
    for (const [kanaal, sleutel, wat] of KANALEN)
      expect(r.stderr, `${kanaal}: ${sleutel}`).toContain(`✗ ${kanaal}: ${sleutel}\n  ${wat}: ${FOUT}`);
  });

  test('gate-basis/AC-5: no message in the ratchet still starts with "let op: geen merge-base"', () => {
    const dir = maakRepo({ zonderOrigin: true });
    for (const inCi of [false, true]) {
      const r = draai(dir, inCi);
      expectAbsent(`${r.stdout}\n${r.stderr}`, /let op: geen merge-base/, {
        recognizes: [
          'let op: geen merge-base met origin/main; ac-toets toetst niets',
          'ac-toets: let op: geen merge-base',
        ],
        allows: [ZONDER_ORIGIN],
      });
    }
  });

  test('gate-basis/AC-5: with origin/main there is no geen-basis violation (control for the red cases)', () => {
    const dir = maakRepo();
    const r = draai(dir, false);
    expect(r.stderr).not.toContain('geen-basis');
    expect(r.stderr).not.toContain('no base:');
  });

  test('gate-basis/AC-5: acToetsMeldingen no longer exists in ac-toets.mjs', async () => {
    const mod = await laadKit('ac-toets.mjs');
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
    const specTekst = (acs: string) =>
      `---\nstatus: voorstel\nnamespace: x\n---\n\n# X\n\n## Acceptatiecriteria\n\n${acs}\n\n## Testplan\n`;
    const OUD = '- **x/AC-1** — Old. Toets: `test/rails/x.test.ts`';
    const BASISBESTANDEN = {
      'package.json': JSON.stringify({ scripts: {} }),
      'src/leeg.ts': 'export {};\n',
      [ADR]: '# 0100 — Process\n\nStatus: geaccepteerd\n',
    };

    /** HEAD on origin/main with a clean worktree; `eerste` is the commit before it, `laatste` the last commit. */
    function opMainMet(eerste: Record<string, string>, laatste: Record<string, string>): string {
      const dir = nieuweRepo();
      schrijf(dir, { ...BASISBESTANDEN, ...eerste });
      git(dir, 'add', '-A');
      git(dir, 'commit', '-qm', 'first');
      schrijf(dir, laatste);
      git(dir, 'add', '-A');
      git(dir, 'commit', '-qm', 'last');
      zetOrigin(dir);
      expect(git(dir, 'status', '--porcelain', '--untracked-files=no')).toBe('');
      return dir;
    }

    async function acToetsSleutels(dir: string): Promise<string[]> {
      const mod = await laadKit('ac-toets.mjs');
      const functie = unsafeCast<(root: string) => { key: string }[]>(
        mod['acToetsUitGit'],
        'acToetsUitGit(root): Violation[] (spec gate-basis: no inCi anymore)',
      );
      return functie(dir).map(({ key }) => key);
    }

    function roadmap(dir: string, inCi = false) {
      const env = Object.fromEntries(Object.entries(process.env).filter(([naam]) => naam !== 'GITHUB_ACTIONS'));
      return spawnSync(process.execPath, [path.join(ROOT, 'scripts/kit/check-roadmap.mjs')], {
        cwd: dir,
        encoding: 'utf8',
        env: inCi ? { ...env, GITHUB_ACTIONS: 'true' } : env,
      });
    }

    test('gate-basis/AC-6: ac-toets is red when the last commit on main adds an AC without Toets', async () => {
      const dir = opMainMet(
        { [SPEC]: specTekst(OUD) },
        { [SPEC]: specTekst(`${OUD}\n- **x/AC-2** — New, without a field.`) },
      );
      expect(await acToetsSleutels(dir)).toStrictEqual([`docs:ac-toets:${SPEC}:11:AC-2`]);
    });

    test('gate-basis/AC-6: ac-toets is green when the last commit adds an AC with a valid Toets or does nothing with ACs', async () => {
      const met = opMainMet(
        { [SPEC]: specTekst(OUD) },
        { [SPEC]: specTekst(`${OUD}\n- **x/AC-2** — New. Toets: \`test/rails/x.test.ts\``) },
      );
      expect(await acToetsSleutels(met)).toStrictEqual([]);
      const zonder = opMainMet(
        { [SPEC]: specTekst(`${OUD}\n- **x/AC-2** — New without a field.`) },
        { 'notities.txt': 'x\n' },
      );
      expect(await acToetsSleutels(zonder)).toStrictEqual([]);
    });

    test('gate-basis/AC-6: check:roadmap is red when the last commit on main adds an [x] without evidence', () => {
      const dir = opMainMet(
        { 'docs/roadmap.md': '# Roadmap\n\n## Part\n\n- [ ] Task A\n' },
        { 'docs/roadmap.md': '# Roadmap\n\n## Part\n\n- [x] Task A\n' },
      );
      const r = roadmap(dir);
      expect(r.status).toBe(1);
      expect(r.stderr).toContain('✗ check:roadmap: docs/roadmap.md:5: checkmark without evidence; ');
      expect(roadmap(dir, true).stderr).toContain('::error::docs/roadmap.md:5: checkmark without evidence; ');
    });

    test('gate-basis/AC-6: check:roadmap is green without such a change in the last commit, or with evidence added', () => {
      const zonder = opMainMet(
        { 'docs/roadmap.md': '# Roadmap\n\n## Part\n\n- [ ] Task A\n' },
        { 'notities.txt': 'x\n' },
      );
      const gewoon = roadmap(zonder);
      expect(gewoon.stderr).toBe('');
      expect(gewoon.status).toBe(0);
      const met = opMainMet(
        { 'docs/roadmap.md': '# Roadmap\n\n## Part\n\n- [ ] Task A\n' },
        { 'docs/roadmap.md': '# Roadmap\n\n## Part\n\n- [x] Task A (#12)\n' },
      );
      expect(roadmap(met).status).toBe(0);
    });

    test('gate-basis/AC-6: a first commit on main (nothing to compare) is green for ac-toets and check:roadmap', async () => {
      const dir = nieuweRepo();
      schrijf(dir, {
        ...BASISBESTANDEN,
        [SPEC]: specTekst('- **x/AC-1** — New without a field.'),
        'docs/roadmap.md': '# Roadmap\n\n## Part\n\n- [x] Task A\n',
      });
      git(dir, 'add', '-A');
      git(dir, 'commit', '-qm', 'first');
      zetOrigin(dir);
      expect(await acToetsSleutels(dir)).toStrictEqual([]);
      expect(roadmap(dir).status).toBe(0);
    });
  },
);

describe('gate-basis/AC-10: a git error is never read as a dirty worktree', { timeout: 60_000 }, () => {
  /** HEAD on origin/main with two commits and a clean worktree, but the loose object of `HEAD^{tree}` is gone. */
  function zonderBoomObject(): string {
    const { dir } = opMain(2);
    const tree = git(dir, 'rev-parse', 'HEAD^{tree}');
    const objectPad = path.join(dir, '.git', 'objects', tree.slice(0, 2), tree.slice(2));
    expect(existsSync(objectPad), `loose object of the tree is missing: ${objectPad}`).toBe(true);
    chmodSync(objectPad, 0o600);
    rmSync(objectPad);
    return dir;
  }

  test('gate-basis/AC-10: an unreadable HEAD tree gives basis null, opMain false and a fout with the git status and stderr', async () => {
    const dir = zonderBoomObject();
    const diff = spawnSync('git', ['diff', '--quiet', 'HEAD', '--'], { cwd: dir, encoding: 'utf8' });
    expect(
      diff.status,
      `precondition: git diff --quiet HEAD must be a git error, stderr: ${diff.stderr}`,
    ).toBeGreaterThanOrEqual(128);
    expect(git(dir, 'rev-parse', 'HEAD')).not.toBe('');
    const uit = await vergelijk(dir);
    expect(uit.basis).toBeNull();
    expect(uit.opMain).toBe(false);
    expect(uit.fout, 'fout must name the failed command and its status').toMatch(
      /^no base: git diff --quiet HEAD failed with status \d+/,
    );
    expect(uit.fout, 'fout must contain the stderr of git').toContain('bad tree object HEAD');
  });
});

describe('gate-basis/AC-7: no gate calls git merge-base itself', () => {
  const GATES = [
    'ac-toets.mjs',
    // CHANGED (spec schaduwmodus-weg, gate-basis/AC-7 rewritten): schaduw.mjs is gone.
    'leesbudget.mjs',
    'onderdrukkingen.mjs',
    'check-roadmap.mjs',
    'check-migrations.mjs',
    'check-docs.mjs',
  ];
  const lees = (naam: string) => readFileSync(path.join(ROOT, 'scripts/kit', naam), 'utf8');
  // Directly from basis.mjs, or through `basisVan` from leesbudget.mjs (which itself imports vergelijkingsbasis).
  const DIRECT = /import\s[^;]*\bvergelijkingsbasis\b[^;]*from\s+'\.\/basis\.mjs'/;
  const VIA_BASISVAN = /import\s[^;]*\bbasisVan\b[^;]*from\s+'\.\/leesbudget\.mjs'/;

  test.each(GATES)("gate-basis/AC-7: %s passes no 'merge-base' as an argument to git", (naam) => {
    expect(lees(naam)).not.toContain("['merge-base'");
  });

  test.each(GATES)(
    'gate-basis/AC-7: %s imports vergelijkingsbasis (directly or through basisVan from leesbudget.mjs)',
    (naam) => {
      const tekst = lees(naam);
      const direct = DIRECT.test(tekst);
      const via = naam !== 'leesbudget.mjs' && VIA_BASISVAN.test(tekst);
      expect(direct || via, `${naam} does not import vergelijkingsbasis`).toBe(true);
    },
  );

  test('gate-basis/AC-7: leesbudget.mjs imports vergelijkingsbasis itself and exports basisVan for ac-dekking and check-docs', () => {
    expect(lees('leesbudget.mjs')).toMatch(DIRECT);
    expect(lees('leesbudget.mjs')).toMatch(/export function basisVan\b/);
  });

  test('gate-basis/AC-7: basis.mjs is the only place with the git merge-base (and exists)', () => {
    expect(existsSync(BASIS_MODULE), 'scripts/kit/basis.mjs does not exist').toBe(true);
    expect(readFileSync(BASIS_MODULE, 'utf8')).toContain('merge-base');
  });
});
