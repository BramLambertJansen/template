// english-conversion-names/AC-11: a pull request that adds a file or directory with a Dutch word in its name makes
// `check:language` red. The kept names of D3 and `input-nul` do not.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { cleanup, makeRepo, ROOT, type RepoSpec } from './check-language-kit.ts';

afterEach(cleanup);

const CODE = 'export const value = 1;\n';
const PAGE = '# A page\n\nThe page says one thing.\n';

function check(spec: RepoSpec) {
  const repo = makeRepo(spec);
  const result = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kit/check-language-cli.mjs')], {
    cwd: repo,
    encoding: 'utf8',
    env: { ...process.env, GITHUB_EVENT_NAME: 'pull_request', PR_BODY: '', GITHUB_STEP_SUMMARY: '' },
    timeout: 60_000,
  });
  return { status: result.status, output: `${result.stdout}\n${result.stderr}` };
}

const added = (file: string) => check({ base: {}, head: { write: { [file]: file.endsWith('.md') ? PAGE : CODE } } });

describe('english-conversion-names/AC-11: a new Dutch file or directory name is red', () => {
  test.each([
    'src/web/lijst.ts',
    'scripts/kit/nieuwe-lijst.mjs',
    'docs/operations/nieuwe-regel.md',
    'src/lijst/index.ts',
    'e2e/fixtures/overzicht/page.css',
    'docs/operations/privacyregister-kopie.md',
    'docs/template/lijst.md',
    'src/web/routes/_app/users.bestanden.tsx',
    'src/web/list.test-gebruikers.ts',
    'src/web/ui/expand-gebruikers.tsx',
  ])('english-conversion-names/AC-11: %s', (file) => {
    const run = added(file);
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(file);
  });

  test('english-conversion-names/AC-11: a file that gets a Dutch name by a rename is red', () => {
    const run = check({
      base: { 'src/web/list.ts': CODE },
      head: { rename: [['src/web/list.ts', 'src/web/lijst.ts']] },
    });
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain('src/web/lijst.ts');
  });
});

describe('english-conversion-names/AC-11: what keeps its name is not red', () => {
  test.each([
    'src/web/list.ts',
    'src/core/api/http/input-nul.test.ts',
    'docs/template/specs/nieuwe-lijst.md',
    'docs/template/adr/0200-nieuwe-lijst.md',
    'docs/plans/nieuwe-lijst.md',
    'docs/template-changelog.d/nieuwe-lijst.md',
    'docs/normen-vervallen.md',
    'docs/operations/privacyregister.md',
    'test/rails/privacyregister.test.ts',
    'src/web/routes/_app/bestanden.tsx',
    'src/web/routes/_app/email-bevestigen.tsx',
    'src/web/routes/uitnodiging.tsx',
    'test/scripts/english-nieuwe-lijst.test.ts',
    'test/scripts/expand-nieuwe-lijst.test.ts',
  ])('english-conversion-names/AC-11: %s', (file) => {
    const run = added(file);
    expect(run.status, run.output).toBe(0);
  });

  test('english-conversion-names/AC-11: a change in a file whose Dutch name is on the base already', () => {
    const run = check({
      base: { 'src/web/lijst.ts': CODE },
      head: { write: { 'src/web/lijst.ts': `${CODE}${CODE.replace('value', 'other')}` } },
    });
    expect(run.status, run.output).toBe(0);
  });

  test('english-conversion-names/AC-11: a committed migration that the branch changes', () => {
    const file = 'db/migrations/20260101000000_nieuwe_lijst.sql';
    const run = check({
      base: { [file]: '-- migrate:up\n' },
      head: { write: { [file]: '-- migrate:up\nselect 1;\n' } },
    });
    expect(run.status, run.output).toBe(0);
  });

  test.each(['scripts/kit/merge-door.mjs', 'scripts/kit/norm-table.mjs'])(
    'english-conversion-names/AC-11: %s holds an English word that reads as Dutch',
    (file) => {
      const run = added(file);
      expect(run.status, run.output).toBe(0);
    },
  );

  test('english-conversion-names/AC-11: an English name in a Dutch directory that is on the base', () => {
    const run = check({ base: { 'src/lijst/index.ts': CODE }, head: { write: { 'src/lijst/view.ts': CODE } } });
    expect(run.status, run.output).toBe(0);
  });
});

describe('english-conversion-names/AC-11: a new Dutch name beside names that are on the base', () => {
  test('english-conversion-names/AC-11: a Dutch name in a Dutch directory that is on the base', () => {
    const run = check({ base: { 'src/lijst/index.ts': CODE }, head: { write: { 'src/lijst/overzicht.ts': CODE } } });
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain('src/lijst/overzicht.ts');
  });

  // D3 keeps the names of committed migrations; a migration that the branch adds is a new name.
  test('english-conversion-names/AC-11: a new migration file', () => {
    const file = 'db/migrations/20260101000000_nieuwe_lijst.sql';
    const run = check({ base: {}, head: { write: { [file]: '-- migrate:up\n' } } });
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(file);
  });
});
