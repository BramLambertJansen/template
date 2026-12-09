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

test('een app-wijziging buiten src/core is groen', () => {
  const root = repo();
  schrijf(root, 'src/web/app.ts', 'export const app = 2;\n');
  commit(root, 'app');

  expect(coreFouten(root, REFS)).toStrictEqual([]);
});

test('een commit die src/core wijzigt faalt', () => {
  const root = repo();
  schrijf(root, 'src/core/a.ts', 'export const a = 99;\n');
  commit(root, 'core aanpassen');

  const fouten = coreFouten(root, REFS);
  expect(fouten).toHaveLength(1);
  expect(fouten[0]).toContain('wijzigt src/core/ buiten een template-merge');
});

test('een nieuw bestand in src/core faalt ook', () => {
  const root = repo();
  schrijf(root, 'src/core/b.ts', 'export const b = 1;\n');
  commit(root, 'core uitbreiden');

  expect(coreFouten(root, REFS)).toHaveLength(1);
});

test('een zuivere template-merge is groen', () => {
  const root = repo();
  templateUpdate(root);
  // --no-ff: as in an app, where main has its own commits and the merge is never a fast-forward.
  git(root, 'merge', '-q', '--no-edit', '--no-ff', 'tmpl');

  expect(coreFouten(root, REFS)).toStrictEqual([]);
});

test('een template-merge met een eigen core-wijziging in de merge zelf faalt', () => {
  const root = repo();
  templateUpdate(root);
  git(root, 'merge', '-q', '--no-commit', '--no-ff', 'tmpl');
  schrijf(root, 'src/core/a.ts', 'export const a = 3;\n');
  commit(root, 'merge template met eigen core-wijziging');

  const fouten = coreFouten(root, REFS);
  expect(fouten).toHaveLength(1);
  expect(fouten[0]).toContain('de merge wijzigt src/core/ zelf');
});

test('een template-merge plus een losse core-commit faalt op die commit', () => {
  const root = repo();
  templateUpdate(root);
  git(root, 'merge', '-q', '--no-edit', 'tmpl');
  schrijf(root, 'src/core/a.ts', 'export const a = 4;\n');
  commit(root, 'core na de merge');

  const fouten = coreFouten(root, REFS);
  expect(fouten).toHaveLength(1);
  expect(fouten[0]).toContain('buiten een template-merge');
});

test('een merge van een andere branch die src/core wijzigt faalt', () => {
  const root = repo();
  git(root, 'switch', '-q', '-c', 'ander', 'main');
  schrijf(root, 'src/core/a.ts', 'export const a = 5;\n');
  commit(root, 'core op een andere branch');
  git(root, 'switch', '-q', 'werk');
  schrijf(root, 'src/web/app.ts', 'export const app = 3;\n');
  commit(root, 'app');
  git(root, 'merge', '-q', '--no-edit', 'ander');

  const fouten = coreFouten(root, REFS);
  expect(fouten.some((fout) => fout.includes('niet in template/main of main staat'))).toBe(true);
});

test('een merge van main die een eerdere template-merge meebrengt is groen', () => {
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

test('een onleesbare template/main faalt dicht', () => {
  const root = repo();

  const fouten = coreFouten(root, { ...REFS, template: 'refs/guard/template' });
  expect(fouten).toHaveLength(1);
  expect(fouten[0]).toContain('niet te lezen');
});

test.each([
  ['{ "onderhoud": { "repository": "Eigenaar/template" } }', 'eigenaar/TEMPLATE', true],
  ['{ "onderhoud": { "repository": "Eigenaar/template" } }', 'eigenaar/meldpunt', false],
  ['{ "gates": [] }', 'eigenaar/template', false],
  ['{ "onderhoud": "Eigenaar/template" }', 'eigenaar/template', false],
])('isTemplateRepo(%s, %s) is %s', (json, repository, verwacht) => {
  expect(isTemplateRepo(json, repository)).toBe(verwacht);
});

test('check-core staat alleen in de template uit, niet in een hernoemde app', () => {
  const gates = readFileSync(path.join(import.meta.dirname, '../../.claude/gates.json'), 'utf8');
  const pkg: unknown = JSON.parse(readFileSync(path.join(import.meta.dirname, '../../package.json'), 'utf8'));
  const template = typeof pkg === 'object' && pkg !== null && 'name' in pkg && pkg.name === 'app-template';

  expect(isTemplateRepo(gates, 'BramLambertJansen/template')).toBe(template);
  expect(isTemplateRepo(gates, 'eigenaar/app')).toBe(false);
});

test('een orphan-commit met eigen src/core, daarna gemerged met main, faalt', () => {
  const root = repo();
  git(root, 'switch', '-q', '--orphan', 'los');
  schrijf(root, 'src/core/a.ts', 'export const a = 66;\n');
  schrijf(root, 'src/web/app.ts', 'export const app = 1;\n');
  commit(root, 'orphan');
  git(root, 'merge', '-q', '--no-edit', '--allow-unrelated-histories', '-s', 'ours', 'main');
  git(root, 'branch', '-q', '-f', 'werk', 'HEAD');

  const fouten = coreFouten(root, REFS);
  expect(fouten.some((fout) => fout.includes('zonder ouder'))).toBe(true);
});

test('een octopus-merge die src/core wijzigt faalt', () => {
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
  expect(fouten.some((fout) => fout.includes('buiten een template-merge'))).toBe(true);
});

test('src/core verwijderen faalt', () => {
  const root = repo();
  git(root, 'rm', '-q', '-r', 'src/core');
  commit(root, 'core weg');

  expect(coreFouten(root, REFS)).toHaveLength(1);
});

test('een merge met omgedraaide ouders (template eerst) en een schone app-branch is groen', () => {
  const root = repo();
  schrijf(root, 'src/web/app.ts', 'export const app = 5;\n');
  commit(root, 'app');
  templateUpdate(root);
  git(root, 'switch', '-q', '-c', 'omgedraaid', 'tmpl');
  git(root, 'merge', '-q', '--no-edit', 'werk');
  git(root, 'branch', '-q', '-f', 'werk', 'HEAD');

  expect(coreFouten(root, REFS)).toStrictEqual([]);
});
