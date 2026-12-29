import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { coreErrors } from '../../scripts/kit/check-core.mjs';

// check-core: a template merge in which the app keeps its OWN version of a zone (the zone stays equal to the first
// parent and differs from the template) is red. Each scenario runs for both zones.
// The branch `tmpl` plays template/main, `main` the main of the app and `werk` the PR branch.
const REFS = { base: 'main', head: 'werk', template: 'tmpl' };
const ZONES = [
  ['src/core', 'src/core/a.ts', 'core'],
  ['docs/template', 'docs/template/a.md', 'template documentation'],
] as const;

function olderMessage(zone: string, name: string): RegExp {
  return new RegExp(
    `^[0-9a-f]{12}: the merge picks an older ${name} \\(${zone}/\\) than an already imported template version$`,
  );
}

function git(root: string, ...args: string[]): void {
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', ...args], {
    cwd: root,
    stdio: 'ignore',
  });
}

function write(root: string, filePath: string, content: string): void {
  mkdirSync(path.dirname(path.join(root, filePath)), { recursive: true });
  writeFileSync(path.join(root, filePath), content);
}

function commit(root: string, notice: string): void {
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', notice);
}

function repo(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'check-core-eigen-'));
  git(root, 'init', '-q', '-b', 'tmpl');
  write(root, 'src/core/a.ts', 'export const a = 1;\n');
  write(root, 'docs/template/a.md', 'version 1\n');
  write(root, 'src/web/app.ts', 'export const app = 1;\n');
  commit(root, 'template');
  git(root, 'switch', '-q', '-c', 'main');
  return root;
}

// The template moves on with a change in the zone file.
function templateUpdate(root: string, file: string): void {
  git(root, 'switch', '-q', 'tmpl');
  write(root, file, 'template: version 2\n');
  commit(root, 'template: zone-update');
}

// In the merge the app keeps its own zone: `-s ours` takes the whole tree of the first parent.
function mergeOwnZone(root: string): void {
  git(root, 'merge', '-q', '--no-edit', '--no-ff', '-s', 'ours', 'tmpl');
}

test.each(ZONES)(
  '(a) %s: the app already had a deviation and keeps it in a template merge: check-core reports an error',
  (zone, file, name) => {
    const root = repo();
    // Before the merge the deviation is already on main (for example an earlier change merged by the owner).
    write(root, file, 'app: own version\n');
    commit(root, 'own deviation on main');
    git(root, 'switch', '-q', '-c', 'werk');
    write(root, 'src/web/app.ts', 'export const app = 2;\n');
    commit(root, 'app');
    templateUpdate(root, file);
    git(root, 'switch', '-q', 'werk');
    mergeOwnZone(root);

    const errors = coreErrors(root, REFS);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(olderMessage(zone, name));
  },
);

test.each(ZONES)(
  '(b) %s: the app had no deviation and picks the old state in the merge while the template moved ahead: check-core reports an error',
  (zone, file, name) => {
    const root = repo();
    git(root, 'switch', '-q', '-c', 'werk');
    write(root, 'src/web/app.ts', 'export const app = 2;\n');
    commit(root, 'app');
    templateUpdate(root, file);
    git(root, 'switch', '-q', 'werk');
    mergeOwnZone(root);

    const errors = coreErrors(root, REFS);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(olderMessage(zone, name));
  },
);
