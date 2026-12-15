import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

// template-release/AC-10 (docs/template/specs/template-release.md): `check:docs-drift` warns in the template, not in an
// app, when a PR changes a path outside docs/ and test/ (not a test file, not generated) without a file under
// docs/template-changelog.d/. Never a block. The option is `driftWaarschuwing(paden, { template })`, by default app
// behavior. The module is loaded typed: the second parameter does not exist yet, so a call with it is not a type error
// but a failed assertion.
interface DriftModule {
  driftWaarschuwing: (paden: readonly string[], opties?: { template?: boolean }) => string | null;
  driftVanRepo: (root?: string, base?: string) => string | null;
}
const drift = unsafeCast<DriftModule>(
  await import('../../scripts/kit/check-docs-drift.mjs'),
  'dynamic import; the shape is in DriftModule',
);
const SCRIPT = path.join(import.meta.dirname, '../../scripts/kit/check-docs-drift.mjs');

const FRAGMENT =
  'no changelog fragment in docs/template-changelog.d/; add one if an app or a user would notice this change';
const SRC = ['src/api/routes/notes.ts'];
const SRC_WAARSCHUWING = drift.driftWaarschuwing(SRC);
const TEMPLATE = { template: true };

describe('template-release/AC-10: driftWaarschuwing with { template: true }', () => {
  test('template-release/AC-10: a path outside docs/ and test/ without a fragment gives the fragment warning', () => {
    expect(drift.driftWaarschuwing(['package.json'], TEMPLATE)).toBe(FRAGMENT);
    expect(drift.driftWaarschuwing(['scripts/kit/template-status.mjs'], TEMPLATE)).toBe(FRAGMENT);
    expect(drift.driftWaarschuwing(['.github/workflows/ci.yml', 'docs/nieuwe-app.md'], TEMPLATE)).toBe(FRAGMENT);
  });

  test('template-release/AC-10: a path under docs/template-changelog.d/ that changes along silences the warning', () => {
    expect(drift.driftWaarschuwing(['package.json', 'docs/template-changelog.d/chore-iets.md'], TEMPLATE)).toBeNull();
  });

  test('template-release/AC-10: only docs/ or only test/ gives no fragment warning', () => {
    expect(drift.driftWaarschuwing(['docs/nieuwe-app.md'], TEMPLATE)).toBeNull();
    expect(drift.driftWaarschuwing(['test/scripts/template-status.test.ts'], TEMPLATE)).toBeNull();
    expect(drift.driftWaarschuwing(['docs/nieuwe-app.md', 'test/rails/x.test.ts'], TEMPLATE)).toBeNull();
  });

  test('template-release/AC-10: a test file outside test/ and a generated file do not count', () => {
    expect(drift.driftWaarschuwing(['src/core/shared/cursor.test.ts'], TEMPLATE)).toBeNull();
    expect(drift.driftWaarschuwing(['e2e/login.spec.ts'], TEMPLATE)).toBeNull();
    expect(drift.driftWaarschuwing(['src/web/routeTree.gen.ts'], TEMPLATE)).toBeNull();
  });

  test('template-release/AC-10: without the option it is the app behavior, also for a path that would warn in the template', () => {
    expect(drift.driftWaarschuwing(['package.json'])).toBeNull();
    expect(drift.driftWaarschuwing(['package.json'], { template: false })).toBeNull();
    expect(drift.driftWaarschuwing(['src/api/routes/notes.ts', 'docs/template-changelog.md'])).toBeNull();
  });

  test('template-release/AC-10: the warning about src/ without docs stays as in release-versie/AC-10', () => {
    expect(SRC_WAARSCHUWING).toContain('src/ changes (1 file)');
    expect(drift.driftWaarschuwing(SRC, { template: false })).toBe(SRC_WAARSCHUWING);
  });

  test('template-release/AC-10: both warnings come in one string, first the one about src/, separated by "; "', () => {
    expect(drift.driftWaarschuwing(SRC, TEMPLATE)).toBe(`${SRC_WAARSCHUWING ?? ''}; ${FRAGMENT}`);
  });

  test('template-release/AC-10: the change list silences the warning about src/ but not the one about the fragment', () => {
    expect(drift.driftWaarschuwing([...SRC, 'docs/template-changelog.md'], TEMPLATE)).toBe(FRAGMENT);
  });

  test('template-release/AC-10: a fragment silences the warning about src/ and the one about the fragment', () => {
    expect(drift.driftWaarschuwing([...SRC, 'docs/template-changelog.d/een.md'], TEMPLATE)).toBeNull();
  });
});

// --- driftVanRepo and the CLI on fixture repos -----------------------------------------------------------------------

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const GATES_TEMPLATE = JSON.stringify({
  onderhoud: { repository: 'acme/template' },
  template: { repository: 'acme/template' },
});
const GATES_APP = JSON.stringify({ template: { repository: 'acme/template' } });
const GATES_KAPOT = JSON.stringify({ onderhoud: 'broken' });
const GATES_GEEN_JSON = '{ this is no json';

function schrijf(root: string, bestanden: Record<string, string>) {
  for (const [file, content] of Object.entries(bestanden)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
}

function git(root: string, ...args: string[]): void {
  execFileSync('git', args, { cwd: root, stdio: 'ignore' });
}

/**
 * A repo with `origin/main` on the base commit and a second commit with the changed files. `gates` is the text of
 * `.claude/gates.json` in both commits; without it there is none.
 */
function repo(opzet: { gates?: string; wijzig: Record<string, string>; zonderBasis?: boolean }): string {
  const root = mkdtempSync(path.join(tmpdir(), 'check-docs-drift-fragment-'));
  dirs.push(root);
  git(root, 'init', '-q', '-b', 'main');
  schrijf(root, {
    'package.json': '{}\n',
    'src/api/routes/notes.ts': '// begin\n',
    ...(opzet.gates === undefined ? {} : { '.claude/gates.json': opzet.gates }),
  });
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'base');
  if (opzet.zonderBasis !== true) git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(root, 'checkout', '-q', '-b', 'work');
  schrijf(root, opzet.wijzig);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'change');
  return root;
}

const PACKAGE = { 'package.json': '{ "scripts": {} }\n' };
const NOTES = { 'src/api/routes/notes.ts': '// changed\n' };

describe('template-release/AC-10: driftVanRepo recognizes the template by onderhoud in .claude/gates.json', () => {
  test('template-release/AC-10: with onderhoud.repository a change outside docs/ and test/ gives the fragment warning', () => {
    expect(drift.driftVanRepo(repo({ gates: GATES_TEMPLATE, wijzig: PACKAGE }))).toBe(FRAGMENT);
  });

  test('template-release/AC-10: with a fragment in the change it is silent', () => {
    const root = repo({ gates: GATES_TEMPLATE, wijzig: { ...PACKAGE, 'docs/template-changelog.d/een.md': 'x\n' } });

    expect(drift.driftVanRepo(root)).toBeNull();
  });

  test('template-release/AC-10: the same change in a repo without onderhoud (an app) is silent', () => {
    expect(drift.driftVanRepo(repo({ gates: GATES_APP, wijzig: PACKAGE }))).toBeNull();
  });

  test('template-release/AC-10: with "onderhoud": "broken" it is silent, no error and no warning', () => {
    expect(drift.driftVanRepo(repo({ gates: GATES_KAPOT, wijzig: PACKAGE }))).toBeNull();
  });

  test('template-release/AC-10: a gates.json that is no JSON silently counts as an app, also with a change in src/', () => {
    const geenJson = repo({ gates: GATES_GEEN_JSON, wijzig: PACKAGE });
    const metSrc = repo({ gates: GATES_GEEN_JSON, wijzig: NOTES });

    expect(drift.driftVanRepo(geenJson)).toBeNull();
    expect(drift.driftVanRepo(metSrc)).toBe(SRC_WAARSCHUWING);
  });

  test('template-release/AC-10: without .claude/gates.json the repo counts as an app', () => {
    expect(drift.driftVanRepo(repo({ wijzig: PACKAGE }))).toBeNull();
    expect(drift.driftVanRepo(repo({ wijzig: NOTES }))).toBe(SRC_WAARSCHUWING);
  });

  test('template-release/AC-10: in the template a change in src/ without docs gives both warnings', () => {
    expect(drift.driftVanRepo(repo({ gates: GATES_TEMPLATE, wijzig: NOTES }))).toBe(
      `${SRC_WAARSCHUWING ?? ''}; ${FRAGMENT}`,
    );
  });

  test('template-release/AC-10: an unreadable origin/main stays the existing warning, also in the template', () => {
    const root = repo({ gates: GATES_TEMPLATE, wijzig: PACKAGE, zonderBasis: true });

    expect(drift.driftVanRepo(root)).toContain('origin/main cannot be read');
  });
});

describe('template-release/AC-10: the CLI always ends with exit 0', () => {
  function cli(root: string): { status: number | null; uit: string } {
    const env = { ...process.env };
    Reflect.deleteProperty(env, 'GITHUB_ACTIONS');
    const resultaat = spawnSync('node', [SCRIPT], { cwd: root, env, encoding: 'utf8' });
    return { status: resultaat.status, uit: `${resultaat.stdout}${resultaat.stderr}` };
  }

  test('template-release/AC-10: in the template the CLI reports the fragment warning and stays exit 0', () => {
    const uit = cli(repo({ gates: GATES_TEMPLATE, wijzig: PACKAGE }));

    expect(uit.status, uit.uit).toBe(0);
    expect(uit.uit).toContain(FRAGMENT);
  });

  test('template-release/AC-10: with an invalid gates.json the CLI reports no fragment and stays exit 0', () => {
    const uit = cli(repo({ gates: GATES_KAPOT, wijzig: PACKAGE }));

    expect(uit.status, uit.uit).toBe(0);
    expect(uit.uit).not.toContain(FRAGMENT);
    expect(uit.uit).toContain('check:docs-drift');
  });
});
