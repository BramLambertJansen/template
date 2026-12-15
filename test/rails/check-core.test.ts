import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { coreFouten, isTemplateRepo } from '../../scripts/kit/check-core.mjs';

// check-core (ADR 0040 "Afdwingen"): proves that an app PR that changes src/core fails, also through a merge of another
// branch or an own change in the merge itself, and that a pure template merge and a merge of main are green.
// The branch `tmpl` plays template/main, `main` the main of the app and `werk` the PR branch.
const REFS = { base: 'main', head: 'werk', template: 'tmpl' };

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
  const root = mkdtempSync(path.join(tmpdir(), 'check-core-'));
  git(root, 'init', '-q', '-b', 'tmpl');
  schrijf(root, 'src/core/a.ts', 'export const a = 1;\n');
  schrijf(root, 'src/web/app.ts', 'export const app = 1;\n');
  commit(root, 'template');
  git(root, 'switch', '-q', '-c', 'main');
  git(root, 'switch', '-q', '-c', 'werk');
  return root;
}

// The template moves on with a core change.
function templateUpdate(root: string): void {
  git(root, 'switch', '-q', 'tmpl');
  schrijf(root, 'src/core/a.ts', 'export const a = 2;\n');
  commit(root, 'template: core-update');
  git(root, 'switch', '-q', 'werk');
}

test('an app change outside src/core is green', () => {
  const root = repo();
  schrijf(root, 'src/web/app.ts', 'export const app = 2;\n');
  commit(root, 'app');

  expect(coreFouten(root, REFS)).toStrictEqual([]);
});

test('a commit that changes src/core fails', () => {
  const root = repo();
  schrijf(root, 'src/core/a.ts', 'export const a = 99;\n');
  commit(root, 'change core');

  const fouten = coreFouten(root, REFS);
  expect(fouten).toHaveLength(1);
  expect(fouten[0]).toContain('changes src/core/ outside a template merge');
});

test('a new file in src/core fails too', () => {
  const root = repo();
  schrijf(root, 'src/core/b.ts', 'export const b = 1;\n');
  commit(root, 'extend core');

  expect(coreFouten(root, REFS)).toHaveLength(1);
});

test('a pure template merge is green', () => {
  const root = repo();
  templateUpdate(root);
  // --no-ff: as in an app, where main has its own commits and the merge is never a fast-forward.
  git(root, 'merge', '-q', '--no-edit', '--no-ff', 'tmpl');

  expect(coreFouten(root, REFS)).toStrictEqual([]);
});

test('a template merge with an own core change in the merge itself fails', () => {
  const root = repo();
  templateUpdate(root);
  git(root, 'merge', '-q', '--no-commit', '--no-ff', 'tmpl');
  schrijf(root, 'src/core/a.ts', 'export const a = 3;\n');
  commit(root, 'merge template with own core change');

  const fouten = coreFouten(root, REFS);
  expect(fouten).toHaveLength(1);
  expect(fouten[0]).toContain('the merge changes src/core/ itself');
});

test('a template merge plus a separate core commit fails on that commit', () => {
  const root = repo();
  templateUpdate(root);
  git(root, 'merge', '-q', '--no-edit', 'tmpl');
  schrijf(root, 'src/core/a.ts', 'export const a = 4;\n');
  commit(root, 'core after the merge');

  const fouten = coreFouten(root, REFS);
  expect(fouten).toHaveLength(1);
  expect(fouten[0]).toContain('outside a template merge');
});

test('a merge of another branch that changes src/core fails', () => {
  const root = repo();
  git(root, 'switch', '-q', '-c', 'ander', 'main');
  schrijf(root, 'src/core/a.ts', 'export const a = 5;\n');
  commit(root, 'core on another branch');
  git(root, 'switch', '-q', 'werk');
  schrijf(root, 'src/web/app.ts', 'export const app = 3;\n');
  commit(root, 'app');
  git(root, 'merge', '-q', '--no-edit', 'ander');

  const fouten = coreFouten(root, REFS);
  expect(fouten.some((fout) => fout.includes('not in template/main or main'))).toBe(true);
});

test('a merge of main that brings an earlier template merge along is green', () => {
  const root = repo();
  schrijf(root, 'src/web/app.ts', 'export const app = 4;\n');
  commit(root, 'app');
  templateUpdate(root);
  git(root, 'switch', '-q', 'main');
  git(root, 'merge', '-q', '--no-edit', 'tmpl');
  git(root, 'switch', '-q', 'werk');
  git(root, 'merge', '-q', '--no-edit', 'main');

  expect(coreFouten(root, REFS)).toStrictEqual([]);
});

test('an unreadable template/main fails closed', () => {
  const root = repo();

  const fouten = coreFouten(root, { ...REFS, template: 'refs/guard/template' });
  expect(fouten).toHaveLength(1);
  expect(fouten[0]).toContain('cannot be read');
});

test.each([
  ['{ "onderhoud": { "repository": "Owner/template" } }', 'owner/TEMPLATE', true],
  ['{ "onderhoud": { "repository": "Owner/template" } }', 'owner/helpdesk', false],
  ['{ "gates": [] }', 'owner/template', false],
  ['{ "onderhoud": "Owner/template" }', 'owner/template', false],
])('isTemplateRepo(%s, %s) is %s', (json, repository, verwacht) => {
  expect(isTemplateRepo(json, repository)).toBe(verwacht);
});

test('check-core is off only in the template, not in a renamed app', () => {
  const gates = readFileSync(path.join(import.meta.dirname, '../../.claude/gates.json'), 'utf8');
  const pkg: unknown = JSON.parse(readFileSync(path.join(import.meta.dirname, '../../package.json'), 'utf8'));
  const template = typeof pkg === 'object' && pkg !== null && 'name' in pkg && pkg.name === 'app-template';

  expect(isTemplateRepo(gates, 'BramLambertJansen/template')).toBe(template);
  expect(isTemplateRepo(gates, 'owner/app')).toBe(false);
});

test('an orphan commit with its own src/core, then merged with main, fails', () => {
  const root = repo();
  git(root, 'switch', '-q', '--orphan', 'los');
  schrijf(root, 'src/core/a.ts', 'export const a = 66;\n');
  schrijf(root, 'src/web/app.ts', 'export const app = 1;\n');
  commit(root, 'orphan');
  git(root, 'merge', '-q', '--no-edit', '--allow-unrelated-histories', '-s', 'ours', 'main');
  git(root, 'branch', '-q', '-f', 'werk', 'HEAD');

  const fouten = coreFouten(root, REFS);
  expect(fouten.some((fout) => fout.includes('without a parent'))).toBe(true);
});

test('an octopus merge that changes src/core fails', () => {
  const root = repo();
  templateUpdate(root);
  git(root, 'switch', '-q', '-c', 'derde', 'main');
  schrijf(root, 'src/web/derde.ts', 'export const d = 1;\n');
  commit(root, 'derde');
  git(root, 'switch', '-q', 'werk');
  schrijf(root, 'src/web/app.ts', 'export const app = 6;\n');
  commit(root, 'app');
  git(root, 'merge', '-q', '--no-edit', 'tmpl', 'derde');

  const fouten = coreFouten(root, REFS);
  expect(fouten.some((fout) => fout.includes('outside a template merge'))).toBe(true);
});

test('removing src/core fails', () => {
  const root = repo();
  git(root, 'rm', '-q', '-r', 'src/core');
  commit(root, 'core gone');

  expect(coreFouten(root, REFS)).toHaveLength(1);
});

test('a merge with swapped parents (template first) and a clean app branch is green', () => {
  const root = repo();
  schrijf(root, 'src/web/app.ts', 'export const app = 5;\n');
  commit(root, 'app');
  templateUpdate(root);
  git(root, 'switch', '-q', '-c', 'omgedraaid', 'tmpl');
  git(root, 'merge', '-q', '--no-edit', 'werk');
  git(root, 'branch', '-q', '-f', 'werk', 'HEAD');

  expect(coreFouten(root, REFS)).toStrictEqual([]);
});
