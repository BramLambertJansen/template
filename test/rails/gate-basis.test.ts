import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { expectAbsent } from '../support/absence.ts';
import { maakRepo, RATCHET, ruimOp } from './schaduw-kit.ts';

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
  expect(existsSync(BASIS_MODULE), 'scripts/kit/basis.mjs bestaat niet: de bouw volgt (spec gate-basis)').toBe(true);
  const mod = unsafeCast<Record<string, unknown>>(
    await import(pathToFileURL(BASIS_MODULE).href),
    'dynamische import; de vorm staat in Vergelijk',
  );
  expect(typeof mod['vergelijkingsbasis'], 'basis.mjs exporteert vergelijkingsbasis niet').toBe('function');
  return unsafeCast<Vergelijk>(mod['vergelijkingsbasis'], 'vorm gecontroleerd hierboven (spec gate-basis, Ontwerp)');
}

async function vergelijk(dir: string, base?: string): Promise<Uitkomst> {
  const functie = await laadBasis();
  return base === undefined ? functie(dir) : functie(dir, base);
}

/** A module of the kit, dynamic and with its own shape, so the test compiles before and after the build. */
async function laadKit(naam: string): Promise<Record<string, unknown>> {
  return unsafeCast<Record<string, unknown>>(
    await import(pathToFileURL(path.join(ROOT, 'scripts/kit', naam)).href),
    'dynamische import van een kitmodule; de test controleert de gebruikte export zelf',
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
  git(dir, 'commit', '-qm', `voeg ${naam} toe`);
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
  git(ouder, 'clone', '-q', '--depth', '1', `file://${bron}`, 'kloon');
  const kloon = path.join(ouder, 'kloon');
  expect(git(kloon, 'rev-parse', '--is-shallow-repository')).toBe('true');
  return kloon;
}

const FETCH = 'haal hem op met git fetch origin main (in CI: fetch-depth: 0)';
const ZONDER_ORIGIN = `geen basis: origin/main ontbreekt of heeft geen merge-base met HEAD; ${FETCH}`;
const ONDIEP =
  'geen basis: de kloon is ondiep en HEAD^1 ontbreekt; haal de geschiedenis op met git fetch --unshallow origin (in CI: fetch-depth: 0)';

describe('gate-basis/AC-1: een branch met eigen commits vergelijkt met de merge-base', { timeout: 60_000 }, () => {
  function branchMetEigenCommit(): { dir: string; mergeBase: string; head: string } {
    const { dir, shas } = opMain(2);
    git(dir, 'switch', '-q', '-c', 'werk');
    const head = commit(dir, 'eigen.txt');
    return { dir, mergeBase: shas[1] ?? '', head };
  }

  test('gate-basis/AC-1: basis is de merge-base, opMain false en fout null', async () => {
    const { dir, mergeBase, head } = branchMetEigenCommit();
    expect(mergeBase).not.toBe(head);
    expect(await vergelijk(dir)).toStrictEqual({ basis: mergeBase, opMain: false, fout: null });
  });

  test('gate-basis/AC-1: een expliciete base (branchnaam) geeft dezelfde uitkomst', async () => {
    const { dir, mergeBase } = branchMetEigenCommit();
    expect(await vergelijk(dir, 'main')).toStrictEqual({ basis: mergeBase, opMain: false, fout: null });
  });

  test('gate-basis/AC-1: met een ongecommitte wijziging (gewijzigd, gestaged of nieuw) is het niets anders', async () => {
    const { dir, mergeBase } = branchMetEigenCommit();
    const verwacht = { basis: mergeBase, opMain: false, fout: null };
    schrijf(dir, { 'eigen.txt': 'gewijzigd\n' });
    expect(await vergelijk(dir)).toStrictEqual(verwacht);
    git(dir, 'add', 'eigen.txt');
    expect(await vergelijk(dir)).toStrictEqual(verwacht);
    schrijf(dir, { 'los.txt': 'niet getrackt\n' });
    expect(await vergelijk(dir)).toStrictEqual(verwacht);
  });

  test('gate-basis/AC-1: een branch zonder eigen commits maar achter main krijgt de merge-base, niet de tip van main', async () => {
    const { dir, shas } = opMain(2);
    git(dir, 'switch', '-q', '-c', 'werk');
    commit(dir, 'eigen.txt');
    git(dir, 'switch', '-q', 'main');
    const tip = commit(dir, 'main-door.txt');
    zetOrigin(dir);
    git(dir, 'switch', '-q', 'werk');
    const uit = await vergelijk(dir);
    expect(uit.basis).toBe(shas[1]);
    expect(uit.basis).not.toBe(tip);
    expect(uit.opMain).toBe(false);
  });
});

describe('gate-basis/AC-2: op main is de basis de eerste ouder van HEAD', { timeout: 60_000 }, () => {
  test('gate-basis/AC-2: HEAD gelijk aan origin/main met twee commits en een schone werkmap geeft HEAD^1 en opMain true', async () => {
    const { dir, shas } = opMain(2);
    expect(await vergelijk(dir)).toStrictEqual({ basis: shas[0], opMain: true, fout: null });
  });

  test('gate-basis/AC-2: ook een niet-getrackt bestand houdt de werkmap schoon voor de getrackte bestanden', async () => {
    const { dir, shas } = opMain(2);
    schrijf(dir, { 'los.txt': 'niet getrackt\n' });
    expect(await vergelijk(dir)).toStrictEqual({ basis: shas[0], opMain: true, fout: null });
  });

  test('gate-basis/AC-2: HEAD een voorouder van origin/main (herhaalde run) geeft ook de eerste ouder van HEAD', async () => {
    const { dir, shas } = opMain(3);
    git(dir, 'checkout', '-q', '--detach', shas[1] ?? '');
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(shas[1]);
    expect(await vergelijk(dir)).toStrictEqual({ basis: shas[0], opMain: true, fout: null });
  });

  test('gate-basis/AC-2: een eerste commit (geen ouder, niet ondiep) is niets te vergelijken: basis null, opMain true, fout null', async () => {
    const { dir } = opMain(1);
    expect(await vergelijk(dir)).toStrictEqual({ basis: null, opMain: true, fout: null });
  });

  test('gate-basis/AC-2: een ondiepe kloon (depth 1) op origin/main is rood met git fetch --unshallow', async () => {
    const kloon = ondiepeKloon();
    const uit = await vergelijk(kloon);
    expect(uit.basis).toBeNull();
    expect(uit.opMain).toBe(true);
    expect(uit.fout).toContain('git fetch --unshallow');
    expect(uit.fout).toBe(ONDIEP);
  });

  test('gate-basis/AC-2: een ondiepe kloon is niet rood als de repo toch niets te vergelijken heeft (één commit)', async () => {
    const { dir: bron } = opMain(1);
    const ouder = tijdelijkeMap();
    git(ouder, 'clone', '-q', '--depth', '1', `file://${bron}`, 'kloon');
    expect(await vergelijk(path.join(ouder, 'kloon'))).toStrictEqual({ basis: null, opMain: true, fout: null });
  });
});

describe('gate-basis/AC-3: een gewijzigd getrackt bestand vergelijkt met HEAD', { timeout: 60_000 }, () => {
  test('gate-basis/AC-3: een gewijzigd getrackt bestand geeft basis HEAD en opMain false', async () => {
    const { dir, shas } = opMain(2);
    schrijf(dir, { 'f1.txt': 'gewijzigd\n' });
    expect(await vergelijk(dir)).toStrictEqual({ basis: shas[1], opMain: false, fout: null });
  });

  test('gate-basis/AC-3: een gestaged getrackt bestand (ook een nieuw) geeft basis HEAD en opMain false', async () => {
    const { dir, shas } = opMain(2);
    schrijf(dir, { 'nieuw.txt': 'nieuw\n' });
    git(dir, 'add', 'nieuw.txt');
    expect(await vergelijk(dir)).toStrictEqual({ basis: shas[1], opMain: false, fout: null });
  });

  test('gate-basis/AC-3: een verwijderd getrackt bestand (rm, niet git rm) geeft basis HEAD en opMain false', async () => {
    const { dir, shas } = opMain(2);
    rmSync(path.join(dir, 'f1.txt'));
    expect(await vergelijk(dir)).toStrictEqual({ basis: shas[1], opMain: false, fout: null });
  });

  test('gate-basis/AC-3: een verse branch zonder commit maar met een wijziging vergelijkt met HEAD, niet met de vorige merge', async () => {
    const { dir, shas } = opMain(3);
    git(dir, 'switch', '-q', '-c', 'werk');
    schrijf(dir, { 'f3.txt': 'wijziging\n' });
    const uit = await vergelijk(dir);
    expect(uit.basis).toBe(shas[2]);
    expect(uit.basis).not.toBe(shas[1]);
    expect(uit.opMain).toBe(false);
  });

  test('gate-basis/AC-3: alleen een niet-getrackt bestand verandert niets (rij 5: HEAD^1, opMain true)', async () => {
    const { dir, shas } = opMain(2);
    schrijf(dir, { 'los.txt': 'niet getrackt\n' });
    expect(await vergelijk(dir)).toStrictEqual({ basis: shas[0], opMain: true, fout: null });
  });

  test('gate-basis/AC-3: een ondiepe kloon met een gewijzigd getrackt bestand vergelijkt met HEAD en is niet rood', async () => {
    const kloon = ondiepeKloon();
    schrijf(kloon, { 'f1.txt': 'gewijzigd\n' });
    expect(await vergelijk(kloon)).toStrictEqual({ basis: git(kloon, 'rev-parse', 'HEAD'), opMain: false, fout: null });
  });
});

describe('gate-basis/AC-4: zonder bruikbare origin/main is het rood met de hint', { timeout: 60_000 }, () => {
  const ROOD = { basis: null, opMain: false, fout: ZONDER_ORIGIN };

  test('gate-basis/AC-4: een repo zonder refs/remotes/origin/main geeft fout met git fetch origin main', async () => {
    const dir = nieuweRepo();
    commit(dir, 'a.txt');
    commit(dir, 'b.txt');
    const uit = await vergelijk(dir);
    expect(uit.fout).toContain('git fetch origin main');
    expect(uit).toStrictEqual(ROOD);
  });

  test('gate-basis/AC-4: een origin/main zonder gemeenschappelijke geschiedenis met HEAD geeft dezelfde fout', async () => {
    const dir = nieuweRepo();
    commit(dir, 'a.txt');
    git(dir, 'checkout', '-q', '--orphan', 'los');
    const vreemd = commit(dir, 'vreemd.txt');
    zetOrigin(dir, vreemd);
    git(dir, 'checkout', '-q', 'main');
    expect(await vergelijk(dir)).toStrictEqual(ROOD);
  });

  test('gate-basis/AC-4: de uitkomst is gelijk met en zonder GITHUB_ACTIONS=true', async () => {
    const dir = nieuweRepo();
    commit(dir, 'a.txt');
    vi.stubEnv('GITHUB_ACTIONS', '');
    const lokaal = await vergelijk(dir);
    vi.stubEnv('GITHUB_ACTIONS', 'true');
    const ci = await vergelijk(dir);
    expect(lokaal.fout).toContain('git fetch origin main');
    expect(ci).toStrictEqual(lokaal);
  });

  test('gate-basis/AC-4: een expliciete base die niet bestaat noemt zijn korte naam in de fout', async () => {
    const { dir } = opMain(2);
    const uit = await vergelijk(dir, 'refs/remotes/upstream/bestaat-niet');
    expect(uit.basis).toBeNull();
    expect(uit.fout).toBe(`geen basis: upstream/bestaat-niet ontbreekt of heeft geen merge-base met HEAD; ${FETCH}`);
  });

  test('gate-basis/AC-4: een leesbare origin/main is geen fout (controle op de rode gevallen hierboven)', async () => {
    const { dir } = opMain(2);
    expect((await vergelijk(dir)).fout).toBeNull();
  });
});

describe('gate-basis/AC-5: zonder origin/main is pnpm ratchet rood, lokaal en in CI', { timeout: 120_000 }, () => {
  const FOUT = ZONDER_ORIGIN;
  const KRIMP_WAT =
    'the shrink check, the fragment and changelog retention, the AC coverage and the AC text against main';
  const KANALEN: readonly (readonly [string, string, string])[] = [
    ['check-docs (krimp)', 'docs:normen:geen-basis', KRIMP_WAT],
    ['ac-toets', 'docs:ac-toets:geen-basis', 'ac-toets'],
    ['eslint-onderdrukkingen', 'onderdrukkingen:geen-basis', 'de ratchet op eslint-suppressions.json'],
    ['schaduw-register', 'geen-basis', 'schaduw-register'],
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
    ['lokaal', false],
    ['in CI (GITHUB_ACTIONS=true)', true],
  ])('gate-basis/AC-5: %s geeft elk kanaal zijn strikte geen-basis-overtreding met <wat>: <fout>', (_naam, inCi) => {
    const dir = maakRepo({ register: [], zonderOrigin: true });
    const r = draai(dir, inCi);
    expect(r.status).toBe(1);
    for (const [kanaal, sleutel, wat] of KANALEN)
      expect(r.stderr, `${kanaal}: ${sleutel}`).toContain(`✗ ${kanaal}: ${sleutel}\n  ${wat}: ${FOUT}`);
  });

  test('gate-basis/AC-5: geen melding in de ratchet begint nog met "let op: geen merge-base"', () => {
    const dir = maakRepo({ register: [], zonderOrigin: true });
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

  test('gate-basis/AC-5: mét origin/main is er geen geen-basis-overtreding (controle op de rode gevallen)', () => {
    const dir = maakRepo({ register: [] });
    const r = draai(dir, false);
    expect(r.stderr).not.toContain('geen-basis');
    expect(r.stderr).not.toContain('geen basis:');
  });

  test('gate-basis/AC-5: acToetsMeldingen bestaat niet meer in ac-toets.mjs', async () => {
    const mod = await laadKit('ac-toets.mjs');
    expect(typeof mod['acToetsUitGit']).toBe('function');
    expect(mod['acToetsMeldingen']).toBeUndefined();
  });
});

describe(
  'gate-basis/AC-6: op main vergelijken de diffgates de laatste commit met zijn eerste ouder',
  { timeout: 60_000 },
  () => {
    const SPEC = 'docs/template/specs/x.md';
    const ADR = 'docs/template/adr/0100-proces.md';
    const specTekst = (acs: string) =>
      `---\nstatus: voorstel\nnamespace: x\n---\n\n# X\n\n## Acceptatiecriteria\n\n${acs}\n\n## Testplan\n`;
    const OUD = '- **x/AC-1** — Oud. Toets: `test/rails/x.test.ts`';
    const BASISBESTANDEN = {
      'package.json': JSON.stringify({ scripts: {} }),
      'src/leeg.ts': 'export {};\n',
      [ADR]: '# 0100 — Proces\n\nStatus: geaccepteerd\n',
    };

    /** HEAD on origin/main with a clean worktree; `eerste` is the commit before it, `laatste` the last commit. */
    function opMainMet(eerste: Record<string, string>, laatste: Record<string, string>): string {
      const dir = nieuweRepo();
      schrijf(dir, { ...BASISBESTANDEN, ...eerste });
      git(dir, 'add', '-A');
      git(dir, 'commit', '-qm', 'eerste');
      schrijf(dir, laatste);
      git(dir, 'add', '-A');
      git(dir, 'commit', '-qm', 'laatste');
      zetOrigin(dir);
      expect(git(dir, 'status', '--porcelain', '--untracked-files=no')).toBe('');
      return dir;
    }

    async function acToetsSleutels(dir: string): Promise<string[]> {
      const mod = await laadKit('ac-toets.mjs');
      const functie = unsafeCast<(root: string) => { key: string }[]>(
        mod['acToetsUitGit'],
        'acToetsUitGit(root): Violation[] (spec gate-basis: geen inCi meer)',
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

    test('gate-basis/AC-6: ac-toets is rood als de laatste commit op main een AC zonder Toets toevoegt', async () => {
      const dir = opMainMet(
        { [SPEC]: specTekst(OUD) },
        { [SPEC]: specTekst(`${OUD}\n- **x/AC-2** — Nieuw, zonder veld.`) },
      );
      expect(await acToetsSleutels(dir)).toStrictEqual([`docs:ac-toets:${SPEC}:11:AC-2`]);
    });

    test("gate-basis/AC-6: ac-toets is groen als de laatste commit een AC met geldige Toets toevoegt of niets met AC's doet", async () => {
      const met = opMainMet(
        { [SPEC]: specTekst(OUD) },
        { [SPEC]: specTekst(`${OUD}\n- **x/AC-2** — Nieuw. Toets: \`test/rails/x.test.ts\``) },
      );
      expect(await acToetsSleutels(met)).toStrictEqual([]);
      const zonder = opMainMet(
        { [SPEC]: specTekst(`${OUD}\n- **x/AC-2** — Nieuw zonder veld.`) },
        { 'notities.txt': 'x\n' },
      );
      expect(await acToetsSleutels(zonder)).toStrictEqual([]);
    });

    test('gate-basis/AC-6: check:roadmap is rood als de laatste commit op main een [x] zonder bewijs toevoegt', () => {
      const dir = opMainMet(
        { 'docs/roadmap.md': '# Roadmap\n\n## Stuk\n\n- [ ] Taak A\n' },
        { 'docs/roadmap.md': '# Roadmap\n\n## Stuk\n\n- [x] Taak A\n' },
      );
      const r = roadmap(dir);
      expect(r.status).toBe(1);
      expect(r.stderr).toContain('✗ check:roadmap: docs/roadmap.md:5: vinkje zonder bewijs; ');
      expect(roadmap(dir, true).stderr).toContain('::error::docs/roadmap.md:5: vinkje zonder bewijs; ');
    });

    test("gate-basis/AC-6: check:roadmap is groen zonder zo'n wijziging in de laatste commit, of met bewijs erbij", () => {
      const zonder = opMainMet(
        { 'docs/roadmap.md': '# Roadmap\n\n## Stuk\n\n- [ ] Taak A\n' },
        { 'notities.txt': 'x\n' },
      );
      const gewoon = roadmap(zonder);
      expect(gewoon.stderr).toBe('');
      expect(gewoon.status).toBe(0);
      const met = opMainMet(
        { 'docs/roadmap.md': '# Roadmap\n\n## Stuk\n\n- [ ] Taak A\n' },
        { 'docs/roadmap.md': '# Roadmap\n\n## Stuk\n\n- [x] Taak A (#12)\n' },
      );
      expect(roadmap(met).status).toBe(0);
    });

    test('gate-basis/AC-6: een eerste commit op main (niets te vergelijken) is groen voor ac-toets en check:roadmap', async () => {
      const dir = nieuweRepo();
      schrijf(dir, {
        ...BASISBESTANDEN,
        [SPEC]: specTekst('- **x/AC-1** — Nieuw zonder veld.'),
        'docs/roadmap.md': '# Roadmap\n\n## Stuk\n\n- [x] Taak A\n',
      });
      git(dir, 'add', '-A');
      git(dir, 'commit', '-qm', 'eerste');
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

describe('gate-basis/AC-7: geen gate roept zelf git merge-base aan', () => {
  const GATES = [
    'ac-toets.mjs',
    'schaduw.mjs',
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

  test.each(GATES)("gate-basis/AC-7: %s geeft geen 'merge-base' als argument aan git", (naam) => {
    expect(lees(naam)).not.toContain("['merge-base'");
  });

  test.each(GATES)(
    'gate-basis/AC-7: %s importeert vergelijkingsbasis (direct of via basisVan uit leesbudget.mjs)',
    (naam) => {
      const tekst = lees(naam);
      const direct = DIRECT.test(tekst);
      const via = naam !== 'leesbudget.mjs' && VIA_BASISVAN.test(tekst);
      expect(direct || via, `${naam} importeert vergelijkingsbasis niet`).toBe(true);
    },
  );

  test('gate-basis/AC-7: leesbudget.mjs importeert vergelijkingsbasis zelf en exporteert basisVan voor ac-dekking en check-docs', () => {
    expect(lees('leesbudget.mjs')).toMatch(DIRECT);
    expect(lees('leesbudget.mjs')).toMatch(/export function basisVan\b/);
  });

  test('gate-basis/AC-7: basis.mjs is de enige plek met de git merge-base (en bestaat)', () => {
    expect(existsSync(BASIS_MODULE), 'scripts/kit/basis.mjs bestaat niet').toBe(true);
    expect(readFileSync(BASIS_MODULE, 'utf8')).toContain('merge-base');
  });
});
