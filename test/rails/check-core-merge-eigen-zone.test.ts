import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { coreFouten } from '../../scripts/kit/check-core.mjs';

// check-core: a template merge in which the app keeps its OWN version of a zone (the zone stays equal to the first
// parent and differs from the template) is red. Each scenario runs for both zones.
// The branch `tmpl` plays template/main, `main` the main of the app and `werk` the PR branch.
const REFS = { base: 'main', head: 'werk', template: 'tmpl' };
const ZONES = [
  ['src/core', 'src/core/a.ts', 'core'],
  ['docs/template', 'docs/template/a.md', 'template documentation'],
] as const;

function oudereMelding(zone: string, naam: string): RegExp {
  return new RegExp(
    `^[0-9a-f]{12}: the merge picks an older ${naam} \\(${zone}/\\) than an already imported template version$`,
  );
}

function git(root: string, ...args: string[]): void {
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', ...args], {
    cwd: root,
    stdio: 'ignore',
  });
}

function schrijf(root: string, pad: string, inhoud: string): void {
  mkdirSync(path.dirname(path.join(root, pad)), { recursive: true });
  writeFileSync(path.join(root, pad), inhoud);
}

function commit(root: string, bericht: string): void {
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', bericht);
}

function repo(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'check-core-eigen-'));
  git(root, 'init', '-q', '-b', 'tmpl');
  schrijf(root, 'src/core/a.ts', 'export const a = 1;\n');
  schrijf(root, 'docs/template/a.md', 'version 1\n');
  schrijf(root, 'src/web/app.ts', 'export const app = 1;\n');
  commit(root, 'template');
  git(root, 'switch', '-q', '-c', 'main');
  return root;
}

// The template moves on with a change in the zone file.
function templateUpdate(root: string, bestand: string): void {
  git(root, 'switch', '-q', 'tmpl');
  schrijf(root, bestand, 'template: version 2\n');
  commit(root, 'template: zone-update');
}

// In the merge the app keeps its own zone: `-s ours` takes the whole tree of the first parent.
function mergeEigenZone(root: string): void {
  git(root, 'merge', '-q', '--no-edit', '--no-ff', '-s', 'ours', 'tmpl');
}

test.each(ZONES)(
  '(a) %s: the app already had a deviation and keeps it in a template merge: check-core reports an error',
  (zone, bestand, naam) => {
    const root = repo();
    // Before the merge the deviation is already on main (for example an earlier change merged by the owner).
    schrijf(root, bestand, 'app: own version\n');
    commit(root, 'own deviation on main');
    git(root, 'switch', '-q', '-c', 'werk');
    schrijf(root, 'src/web/app.ts', 'export const app = 2;\n');
    commit(root, 'app');
    templateUpdate(root, bestand);
    git(root, 'switch', '-q', 'werk');
    mergeEigenZone(root);

    const fouten = coreFouten(root, REFS);
    expect(fouten).toHaveLength(1);
    expect(fouten[0]).toMatch(oudereMelding(zone, naam));
  },
);

test.each(ZONES)(
  '(b) %s: the app had no deviation and picks the old state in the merge while the template moved ahead: check-core reports an error',
  (zone, bestand, naam) => {
    const root = repo();
    git(root, 'switch', '-q', '-c', 'werk');
    schrijf(root, 'src/web/app.ts', 'export const app = 2;\n');
    commit(root, 'app');
    templateUpdate(root, bestand);
    git(root, 'switch', '-q', 'werk');
    mergeEigenZone(root);

    const fouten = coreFouten(root, REFS);
    expect(fouten).toHaveLength(1);
    expect(fouten[0]).toMatch(oudereMelding(zone, naam));
  },
);
