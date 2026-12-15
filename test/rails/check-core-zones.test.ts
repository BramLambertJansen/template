import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { coreFouten } from '../../scripts/kit/check-core.mjs';

// templateregime/AC-8 (docs/specs/templateregime.md, ADR 0089): check-core guards `src/core` and `docs/template` each
// as a zone. An app PR that changes `docs/template/` outside a trusted template merge fails with the zone in the
// message. The entry point stays `coreFouten(root, refs)`. The cases for `src/core` are in check-core.test.ts; here the
// same cases for `docs/template` and the combination of both zones. Set up like check-core.test.ts: `tmpl` plays
// template/main, `main` the main of the app, `werk` the PR.
const REFS = { base: 'main', head: 'werk', template: 'tmpl' };
const CORE = 'src/core';
const DOCS = 'docs/template';
const DOCS_BESTAND = `${DOCS}/adr/0001-voorbeeld.md`;
const CORE_BESTAND = `${CORE}/a.ts`;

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
  const root = mkdtempSync(path.join(tmpdir(), 'check-core-zones-'));
  git(root, 'init', '-q', '-b', 'tmpl');
  schrijf(root, CORE_BESTAND, 'export const a = 1;\n');
  schrijf(root, DOCS_BESTAND, '# Example\n');
  schrijf(root, 'src/web/app.ts', 'export const app = 1;\n');
  commit(root, 'template');
  git(root, 'switch', '-q', '-c', 'main');
  git(root, 'switch', '-q', '-c', 'werk');
  return root;
}

// The template moves on with a change in docs/template (and optionally also in src/core).
function templateUpdate(root: string, metCore = false): void {
  git(root, 'switch', '-q', 'tmpl');
  schrijf(root, DOCS_BESTAND, '# Example, updated\n');
  if (metCore) schrijf(root, CORE_BESTAND, 'export const a = 2;\n');
  commit(root, 'template: update');
  git(root, 'switch', '-q', 'werk');
}

describe('templateregime/AC-8 docs/template as a zone', () => {
  test('templateregime/AC-8 an app change outside both zones is green, and an app change in docs/template fails with the zone in the message', () => {
    const root = repo();
    schrijf(root, 'src/web/app.ts', 'export const app = 2;\n');
    commit(root, 'app');
    expect(coreFouten(root, REFS)).toStrictEqual([]);

    schrijf(root, DOCS_BESTAND, '# Example, changed by the app\n');
    commit(root, 'change template document');

    const fouten = coreFouten(root, REFS);
    expect(fouten).toHaveLength(1);
    expect(fouten[0]).toContain('docs/template/');
    expect(fouten[0]).toContain('outside a template merge');
  });

  test('templateregime/AC-8 a new file in docs/template fails too', () => {
    const root = repo();
    schrijf(root, `${DOCS}/specs/0002-nieuw.md`, '# New\n');
    commit(root, 'add template document');

    const fouten = coreFouten(root, REFS);
    expect(fouten).toHaveLength(1);
    expect(fouten[0]).toContain('docs/template/');
  });

  test('templateregime/AC-8 removing docs/template fails', () => {
    const root = repo();
    git(root, 'rm', '-q', '-r', DOCS);
    commit(root, 'template documents gone');

    const fouten = coreFouten(root, REFS);
    expect(fouten).toHaveLength(1);
    expect(fouten[0]).toContain('docs/template/');
  });

  test('templateregime/AC-8 a pure template merge that changes docs/template is green', () => {
    const root = repo();
    templateUpdate(root);
    git(root, 'merge', '-q', '--no-edit', '--no-ff', 'tmpl');

    expect(coreFouten(root, REFS)).toStrictEqual([]);
  });

  test('templateregime/AC-8 a template merge with an own change in docs/template in the merge itself fails', () => {
    const root = repo();
    templateUpdate(root);
    git(root, 'merge', '-q', '--no-commit', '--no-ff', 'tmpl');
    schrijf(root, DOCS_BESTAND, '# Example, own change in the merge\n');
    commit(root, 'merge template with own change');

    const fouten = coreFouten(root, REFS);
    expect(fouten).toHaveLength(1);
    expect(fouten[0]).toContain('the merge changes docs/template/ itself');
  });

  test('templateregime/AC-8 a template merge plus a separate commit in docs/template fails on that commit', () => {
    const root = repo();
    templateUpdate(root);
    git(root, 'merge', '-q', '--no-edit', 'tmpl');
    schrijf(root, DOCS_BESTAND, '# Example, after the merge\n');
    commit(root, 'template document after the merge');

    const fouten = coreFouten(root, REFS);
    expect(fouten).toHaveLength(1);
    expect(fouten[0]).toContain('docs/template/');
    expect(fouten[0]).toContain('outside a template merge');
  });

  test('templateregime/AC-8 a merge of another branch that changes docs/template fails', () => {
    const root = repo();
    git(root, 'switch', '-q', '-c', 'ander', 'main');
    schrijf(root, DOCS_BESTAND, '# Example, on another branch\n');
    commit(root, 'template document on another branch');
    git(root, 'switch', '-q', 'werk');
    schrijf(root, 'src/web/app.ts', 'export const app = 3;\n');
    commit(root, 'app');
    git(root, 'merge', '-q', '--no-edit', 'ander');

    const fouten = coreFouten(root, REFS);
    expect(
      fouten.some((fout) => fout.includes('not in template/main or main') && fout.includes('docs/template/')),
    ).toBe(true);
  });

  test('templateregime/AC-8 a merge of main that brings an earlier template merge along is green', () => {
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

  test('templateregime/AC-8 an octopus merge that changes docs/template fails', () => {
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
    expect(fouten.some((fout) => fout.includes('outside a template merge') && fout.includes('docs/template/'))).toBe(
      true,
    );
  });
});

describe('templateregime/AC-8 both zones side by side', () => {
  test('templateregime/AC-8 a pure template merge that changes both zones is green', () => {
    const root = repo();
    templateUpdate(root, true);
    git(root, 'merge', '-q', '--no-edit', '--no-ff', 'tmpl');

    expect(coreFouten(root, REFS)).toStrictEqual([]);
  });

  test('templateregime/AC-8 a commit that changes both zones names both zones, a commit in one zone only that zone', () => {
    const root = repo();
    schrijf(root, CORE_BESTAND, 'export const a = 9;\n');
    commit(root, 'core only');
    const alleenCore = coreFouten(root, REFS).join('\n');

    schrijf(root, DOCS_BESTAND, '# Example, docs only\n');
    commit(root, 'docs only');
    const beide = coreFouten(root, REFS).join('\n');

    expect(alleenCore).toContain('src/core/');
    expect(alleenCore).not.toContain('docs/template');
    expect(beide).toContain('src/core/');
    expect(beide).toContain('docs/template/');
  });

  test('templateregime/AC-8 a merge that makes an own change in docs/template while src/core comes purely from the template fails only on docs/template', () => {
    const root = repo();
    templateUpdate(root, true);
    git(root, 'merge', '-q', '--no-commit', '--no-ff', 'tmpl');
    schrijf(root, DOCS_BESTAND, '# Example, own change in the merge\n');
    commit(root, 'merge template with own change in docs/template');

    const fouten = coreFouten(root, REFS);
    expect(fouten).toHaveLength(1);
    expect(fouten[0]).toContain('the merge changes docs/template/ itself');
    expect(fouten[0]).not.toContain('src/core');
  });
});
