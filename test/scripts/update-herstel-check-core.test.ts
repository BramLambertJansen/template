import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { coreErrors } from '../../scripts/kit/check-core.mjs';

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
const OWN = 'src/core/eigen.ts'; // exists only in the app, not in the template
const DOCS = 'docs/template/adr/0001-voorbeeld.md';
const ZONES = 'src/core docs/template'.split(' ');

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function gitRaw(root: string, ...args: string[]) {
  return spawnSync(
    'git',
    ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', '-c', 'commit.gpgsign=false', ...args],
    { cwd: root, encoding: 'utf8' },
  );
}

function git(root: string, ...args: string[]): string {
  const result = gitRaw(root, ...args);
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout.trim();
}

function write(root: string, filePath: string, content: string): void {
  mkdirSync(path.dirname(path.join(root, filePath)), { recursive: true });
  writeFileSync(path.join(root, filePath), content);
}

function commit(root: string, notice: string): void {
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', notice);
}

/** The app on the branch of the update: main deviates in both zones, template/main moves on with the same files. */
function setup(): string {
  const base = mkdtempSync(path.join(tmpdir(), 'update-herstel-'));
  dirs.push(base);
  const template = path.join(base, 'template');
  mkdirSync(template);
  git(template, 'init', '-q', '-b', 'main');
  write(template, CORE, 'export const a = 1;\n');
  write(template, DOCS, '# Example\n');
  write(template, 'src/web/app.ts', 'export const app = 1;\n');
  commit(template, 'template v1');
  const app = path.join(base, 'app');
  execFileSync('git', ['clone', '-q', template, app]);
  git(app, 'remote', 'add', 'template', template);
  write(app, CORE, 'export const a = "own";\n');
  write(app, DOCS, '# Example, own version\n');
  write(app, 'src/web/app.ts', 'export const app = 2;\n');
  write(app, OWN, 'export const own = 1;\n');
  commit(app, 'app: own changes');
  write(template, CORE, 'export const a = 2;\n');
  write(template, 'src/core/b.ts', 'export const b = 1;\n');
  write(template, DOCS, '# Example, updated\n');
  commit(template, 'template v2');
  git(app, 'fetch', '-q', 'template');
  git(app, 'switch', '-q', '-c', 'chore/template-update', 'main');
  return app;
}

/** Step 2 of the procedure: `git merge template/main`; the zones clash, so the merge stays open with conflicts. */
function mergeWithConflict(app: string): void {
  const merge = gitRaw(app, 'merge', 'template/main');
  expect(merge.status, 'the merge should stop on conflicts in both zones').not.toBe(0);
  expect(git(app, 'diff', '--name-only', '--diff-filter=U').split('\n').sort()).toStrictEqual([DOCS, CORE]);
}

/** The repair step of step 3 (docs/nieuwe-app.md): zones from `template/main`; `--no-overlay` also removes own files. */
function putZonesBack(app: string): void {
  git(app, 'checkout', '--no-overlay', 'template/main', '--', ...ZONES);
}

/** The same step without `--no-overlay` (the default, overlay mode): files only the app has stay in place. */
function putZonesBackWithOverlay(app: string): void {
  git(app, 'checkout', 'template/main', '--', ...ZONES);
}

/** Is the path in the worktree and in the HEAD commit? */
function present(app: string, filePath: string): { worktree: boolean; head: boolean } {
  return {
    worktree: existsSync(path.join(app, filePath)),
    head: gitRaw(app, 'cat-file', '-e', `HEAD:${filePath}`).status === 0,
  };
}

/** A merge commit in which the app keeps its own zones: the state in which the repair step is still to follow. */
function mergeWithOwnZones(app: string): void {
  mergeWithConflict(app);
  git(app, 'checkout', '--ours', '--', ...ZONES);
  git(app, 'add', '--', ...ZONES);
  git(app, 'commit', '-q', '--no-edit');
}

function parents(app: string): string[] {
  return git(app, 'rev-list', '--parents', '-n', '1', 'HEAD').split(' ').slice(1);
}

function zoneEqual(app: string, zone: string): boolean {
  return git(app, 'rev-parse', `HEAD:${zone}`) === git(app, 'rev-parse', `template/main:${zone}`);
}

describe('update-herstel/check-core: restoring zones during a template update', () => {
  test('update-herstel/AC-1: restoring during the conflict resolution, before the merge commit, is green', () => {
    const app = setup();
    mergeWithConflict(app);
    putZonesBack(app);
    git(app, 'commit', '-q', '--no-edit');

    expect(parents(app), 'a real merge commit with two parents').toHaveLength(2);
    expect(zoneEqual(app, 'src/core') && zoneEqual(app, 'docs/template')).toBe(true);
    expect(present(app, OWN), '--no-overlay removes the own file of the app from the zone').toStrictEqual({
      worktree: false,
      head: false,
    });
    expect(coreErrors(app, REFS)).toStrictEqual([]);
  });

  test('update-herstel/AC-1: restoring with git commit --amend on the merge commit is green', () => {
    const app = setup();
    mergeWithOwnZones(app);
    expect(present(app, OWN).head, 'before the repair the own file is in the merge commit').toBe(true);
    putZonesBack(app);
    git(app, 'commit', '-q', '--amend', '--no-edit');

    expect(parents(app), 'the amend lets the merge keep two parents').toHaveLength(2);
    expect(zoneEqual(app, 'src/core') && zoneEqual(app, 'docs/template')).toBe(true);
    expect(present(app, OWN)).toStrictEqual({ worktree: false, head: false });
    expect(coreErrors(app, REFS)).toStrictEqual([]);
  });

  test('update-herstel/AC-2: without --no-overlay the own file stays in the zone and check-core is red', () => {
    const app = setup();
    mergeWithConflict(app);
    putZonesBackWithOverlay(app);
    git(app, 'commit', '-q', '--no-edit');

    expect(parents(app), 'still a real merge commit with two parents').toHaveLength(2);
    expect(present(app, OWN), 'overlay leaves files in place that the template does not know').toStrictEqual({
      worktree: true,
      head: true,
    });
    expect(zoneEqual(app, 'src/core')).toBe(false);
    const errors = coreErrors(app, REFS);

    // Only src/core is red: docs/template had no own file and equals the template after the restore.
    expect(zoneEqual(app, 'docs/template')).toBe(true);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^[0-9a-f]{12}: the merge changes src\/core\/ itself \(differs from [0-9a-f]{12}\)$/);
  });

  test('update-herstel/AC-1: the own changes of the app outside the zones stay after the restore', () => {
    const app = setup();
    mergeWithConflict(app);
    putZonesBack(app);
    git(app, 'commit', '-q', '--no-edit');

    expect(git(app, 'show', 'HEAD:src/web/app.ts')).toBe('export const app = 2;');
    expect(git(app, 'show', 'HEAD:src/core/b.ts')).toBe('export const b = 1;');
  });

  test('update-herstel/AC-2: a separate repair commit after the merge is red, on the repair commit itself (both zones)', () => {
    const app = setup();
    mergeWithOwnZones(app);
    putZonesBack(app);
    git(app, 'commit', '-q', '-m', 'fix: restore core and docs/template');

    expect(parents(app), 'the repair commit is an ordinary commit with one parent').toHaveLength(1);
    const short = git(app, 'rev-parse', '--short=12', 'HEAD');
    const errors = coreErrors(app, REFS).filter((error) => error.startsWith(short));

    expect(errors).toHaveLength(2);
    expect(errors.some((error) => error.includes('changes src/core/ outside a template merge'))).toBe(true);
    expect(errors.some((error) => error.includes('changes docs/template/ outside a template merge'))).toBe(true);
  });

  test('update-herstel/AC-2: the merge commit with own zones is also red without the repair (the reason for the repair step)', () => {
    const app = setup();
    mergeWithOwnZones(app);

    const errors = coreErrors(app, REFS);

    // Two different messages, on the same merge commit. src/core: the merge adds b.ts of the template to the own
    // version, so the zone differs from both parents ("de merge wijzigt src/core/ zelf"). docs/template: the merge
    // leaves the zone equal to the first parent (the own version), so no "eigen wijziging in de merge"; check-core
    // reports it anyway, because the own version is older than the template version already imported
    // ("kiest een oudere templatedocumentatie").
    expect(errors.some((error) => error.includes('the merge changes src/core/ itself'))).toBe(true);
    expect(errors.some((error) => error.includes('picks an older template documentation (docs/template/)'))).toBe(true);
    expect(errors).toHaveLength(2);
  });
});
