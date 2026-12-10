import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { coreFouten } from '../../scripts/kit/check-core.mjs';

// Procedure "Een template-update binnenhalen" (docs/nieuwe-app.md, spec template-update), repair step for `src/core/`
// and `docs/template/`: if an app deviates from the template there, the procedure restores them DURING the conflict
// resolution, before the merge commit (or with `git commit --amend` on the merge commit). A separate repair commit
// AFTER the merge is an ordinary commit with one parent that changes the zones, and check-core refuses it
// (`buiten een template-merge`).
// Setup: a real template repo and an app clone with remote `template`; on main the app deviates in both zones
// (conflict with the template), the template moves on. `main` is the base of the PR, `template/main` the template, the
// branch the PR.
const REFS = { base: 'main', head: 'chore/template-update', template: 'template/main' };
const CORE = 'src/core/a.ts';
const EIGEN = 'src/core/eigen.ts'; // exists only in the app, not in the template
const DOCS = 'docs/template/adr/0001-voorbeeld.md';
const ZONES = 'src/core docs/template'.split(' ');

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function gitRuw(root: string, ...args: string[]) {
  return spawnSync(
    'git',
    ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', '-c', 'commit.gpgsign=false', ...args],
    { cwd: root, encoding: 'utf8' },
  );
}

function git(root: string, ...args: string[]): string {
  const result = gitRuw(root, ...args);
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} faalde: ${result.stderr}`);
  return result.stdout.trim();
}

function schrijf(root: string, pad: string, inhoud: string): void {
  mkdirSync(path.dirname(path.join(root, pad)), { recursive: true });
  writeFileSync(path.join(root, pad), inhoud);
}

function commit(root: string, bericht: string): void {
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', bericht);
}

/** The app on the branch of the update: main deviates in both zones, template/main moves on with the same files. */
function opzet(): string {
  const basis = mkdtempSync(path.join(tmpdir(), 'update-herstel-'));
  dirs.push(basis);
  const sjabloon = path.join(basis, 'template');
  mkdirSync(sjabloon);
  git(sjabloon, 'init', '-q', '-b', 'main');
  schrijf(sjabloon, CORE, 'export const a = 1;\n');
  schrijf(sjabloon, DOCS, '# Voorbeeld\n');
  schrijf(sjabloon, 'src/web/app.ts', 'export const app = 1;\n');
  commit(sjabloon, 'template v1');
  const app = path.join(basis, 'app');
  execFileSync('git', ['clone', '-q', sjabloon, app]);
  git(app, 'remote', 'add', 'template', sjabloon);
  schrijf(app, CORE, 'export const a = "eigen";\n');
  schrijf(app, DOCS, '# Voorbeeld, eigen versie\n');
  schrijf(app, 'src/web/app.ts', 'export const app = 2;\n');
  schrijf(app, EIGEN, 'export const eigen = 1;\n');
  commit(app, 'app: eigen wijzigingen');
  schrijf(sjabloon, CORE, 'export const a = 2;\n');
  schrijf(sjabloon, 'src/core/b.ts', 'export const b = 1;\n');
  schrijf(sjabloon, DOCS, '# Voorbeeld, bijgewerkt\n');
  commit(sjabloon, 'template v2');
  git(app, 'fetch', '-q', 'template');
  git(app, 'switch', '-q', '-c', 'chore/template-update', 'main');
  return app;
}

/** Step 2 of the procedure: `git merge template/main`; the zones clash, so the merge stays open with conflicts. */
function mergeMetConflict(app: string): void {
  const merge = gitRuw(app, 'merge', 'template/main');
  expect(merge.status, 'de merge hoort te stoppen op conflicten in beide zones').not.toBe(0);
  expect(git(app, 'diff', '--name-only', '--diff-filter=U').split('\n').sort()).toStrictEqual([DOCS, CORE]);
}

/** The repair step of step 3 (docs/nieuwe-app.md): zones from `template/main`; `--no-overlay` also removes own files. */
function zetZonesTerug(app: string): void {
  git(app, 'checkout', '--no-overlay', 'template/main', '--', ...ZONES);
}

/** The same step without `--no-overlay` (the default, overlay mode): files only the app has stay in place. */
function zetZonesTerugMetOverlay(app: string): void {
  git(app, 'checkout', 'template/main', '--', ...ZONES);
}

/** Is the path in the worktree and in the HEAD commit? */
function aanwezig(app: string, pad: string): { werkmap: boolean; head: boolean } {
  return { werkmap: existsSync(path.join(app, pad)), head: gitRuw(app, 'cat-file', '-e', `HEAD:${pad}`).status === 0 };
}

/** A merge commit in which the app keeps its own zones: the state in which the repair step is still to follow. */
function mergeMetEigenZones(app: string): void {
  mergeMetConflict(app);
  git(app, 'checkout', '--ours', '--', ...ZONES);
  git(app, 'add', '--', ...ZONES);
  git(app, 'commit', '-q', '--no-edit');
}

function ouders(app: string): string[] {
  return git(app, 'rev-list', '--parents', '-n', '1', 'HEAD').split(' ').slice(1);
}

function zoneGelijk(app: string, zone: string): boolean {
  return git(app, 'rev-parse', `HEAD:${zone}`) === git(app, 'rev-parse', `template/main:${zone}`);
}

describe('update-herstel/check-core: zones terugzetten bij een template-update', () => {
  test('update-herstel/AC-1: terugzetten tijdens de conflictoplossing, vóór de merge-commit, is groen', () => {
    const app = opzet();
    mergeMetConflict(app);
    zetZonesTerug(app);
    git(app, 'commit', '-q', '--no-edit');

    expect(ouders(app), 'een echte merge-commit met twee ouders').toHaveLength(2);
    expect(zoneGelijk(app, 'src/core') && zoneGelijk(app, 'docs/template')).toBe(true);
    expect(aanwezig(app, EIGEN), '--no-overlay haalt het eigen bestand van de app uit de zone').toStrictEqual({
      werkmap: false,
      head: false,
    });
    expect(coreFouten(app, REFS)).toStrictEqual([]);
  });

  test('update-herstel/AC-1: terugzetten met git commit --amend op de merge-commit is groen', () => {
    const app = opzet();
    mergeMetEigenZones(app);
    expect(aanwezig(app, EIGEN).head, 'voor het herstel staat het eigen bestand in de merge-commit').toBe(true);
    zetZonesTerug(app);
    git(app, 'commit', '-q', '--amend', '--no-edit');

    expect(ouders(app), 'het amenden laat de merge twee ouders houden').toHaveLength(2);
    expect(zoneGelijk(app, 'src/core') && zoneGelijk(app, 'docs/template')).toBe(true);
    expect(aanwezig(app, EIGEN)).toStrictEqual({ werkmap: false, head: false });
    expect(coreFouten(app, REFS)).toStrictEqual([]);
  });

  test('update-herstel/AC-2: zonder --no-overlay blijft het eigen bestand in de zone staan en is check-core rood', () => {
    const app = opzet();
    mergeMetConflict(app);
    zetZonesTerugMetOverlay(app);
    git(app, 'commit', '-q', '--no-edit');

    expect(ouders(app), 'wel een echte merge-commit met twee ouders').toHaveLength(2);
    expect(aanwezig(app, EIGEN), 'overlay laat bestanden staan die de template niet kent').toStrictEqual({
      werkmap: true,
      head: true,
    });
    expect(zoneGelijk(app, 'src/core')).toBe(false);
    const fouten = coreFouten(app, REFS);

    // Only src/core is red: docs/template had no own file and equals the template after the restore.
    expect(zoneGelijk(app, 'docs/template')).toBe(true);
    expect(fouten).toHaveLength(1);
    expect(fouten[0]).toMatch(/^[0-9a-f]{12}: the merge changes src\/core\/ itself \(differs from [0-9a-f]{12}\)$/);
  });

  test('update-herstel/AC-1: de eigen wijzigingen van de app buiten de zones blijven na het terugzetten staan', () => {
    const app = opzet();
    mergeMetConflict(app);
    zetZonesTerug(app);
    git(app, 'commit', '-q', '--no-edit');

    expect(git(app, 'show', 'HEAD:src/web/app.ts')).toBe('export const app = 2;');
    expect(git(app, 'show', 'HEAD:src/core/b.ts')).toBe('export const b = 1;');
  });

  test('update-herstel/AC-2: een losse herstelcommit na de merge is rood, op de herstelcommit zelf (beide zones)', () => {
    const app = opzet();
    mergeMetEigenZones(app);
    zetZonesTerug(app);
    git(app, 'commit', '-q', '-m', 'fix: core en docs/template terugzetten');

    expect(ouders(app), 'de herstelcommit is een gewone commit met één ouder').toHaveLength(1);
    const kort = git(app, 'rev-parse', '--short=12', 'HEAD');
    const fouten = coreFouten(app, REFS).filter((fout) => fout.startsWith(kort));

    expect(fouten).toHaveLength(2);
    expect(fouten.some((fout) => fout.includes('changes src/core/ outside a template merge'))).toBe(true);
    expect(fouten.some((fout) => fout.includes('changes docs/template/ outside a template merge'))).toBe(true);
  });

  test('update-herstel/AC-2: ook de merge-commit met eigen zones is zonder herstel rood (de reden voor de herstelstap)', () => {
    const app = opzet();
    mergeMetEigenZones(app);

    const fouten = coreFouten(app, REFS);

    // Two different messages, on the same merge commit. src/core: the merge adds b.ts of the template to the own
    // version, so the zone differs from both parents ("de merge wijzigt src/core/ zelf"). docs/template: the merge
    // leaves the zone equal to the first parent (the own version), so no "eigen wijziging in de merge"; check-core
    // reports it anyway, because the own version is older than the template version already imported
    // ("kiest een oudere templatedocumentatie").
    expect(fouten.some((fout) => fout.includes('the merge changes src/core/ itself'))).toBe(true);
    expect(fouten.some((fout) => fout.includes('picks an older template documentation (docs/template/)'))).toBe(true);
    expect(fouten).toHaveLength(2);
  });
});
