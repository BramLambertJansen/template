import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { migrationVerdict } from '../../scripts/kit/check-migrations.mjs';
import { ROOT } from './template-repo-kit';

// Spec template-repo (docs/template/specs/template-repo.md) AC-8: check-migrations reads the URL of the template only
// when it is really needed (an app, an older added migration, no local template ref), and then from
// `git show origin/main:.claude/gates.json`, not from the worktree (that comes from the PR). The CLI really runs here
// against a fixture repo; `https://github.com/…` is redirected to a local repo with a git config (no network).
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const BASE = '20261009000000_baseline.sql';
const NOTES = '20261010120000_notes.sql';
const BETWEEN = '20261009120000_tussen.sql';
const REAL = 'main/real';
const LOCAL = 'work/local';

const content = (name: string) => `-- ${name}\ncreate table t_${name.slice(0, 14)} ();\n`;

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function write(root: string, file: string, text: string): void {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), text);
}

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'template-repo-migrations-'));
  dirs.push(dir);
  return dir;
}

interface Setup {
  /** `.claude/gates.json` on origin/main (the trusted source). */
  main: unknown;
  /** `.claude/gates.json` in the worktree of the PR branch. */
  work: unknown;
}

// An app repo: main (= refs/remotes/origin/main) with two migrations, then the branch `work` with its own gates.json
// and an older migration (TUSSEN) that is also in the template unchanged. No refs/remotes/template/main: it must be
// fetched.
function appRepo({ main, work }: Setup): { root: string; template: string } {
  const root = tempDir();
  git(root, 'init', '-q', '-b', 'main');
  for (const name of [BASE, NOTES]) write(root, `db/migrations/${name}`, content(name));
  write(root, '.claude/gates.json', JSON.stringify(main));
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'baseline');
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(root, 'switch', '-q', '-c', 'work');
  write(root, '.claude/gates.json', JSON.stringify(work));
  write(root, `db/migrations/${BETWEEN}`, content(BETWEEN));
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'work: older migration from the template');
  // The template: main with the same migration, byte for byte.
  const template = tempDir();
  git(template, 'init', '-q', '-b', 'main');
  write(template, `db/migrations/${BETWEEN}`, content(BETWEEN));
  git(template, 'add', '-A');
  git(template, 'commit', '-q', '-m', 'template');
  return { root, template };
}

interface Result {
  status: number | null;
  stdout: string;
  stderr: string;
}

function runCli(root: string, redirect: { repo: string; to: string } | null): Result {
  const targeted: [string, string][] =
    redirect === null ? [] : [[`https://github.com/${redirect.repo}.git`, redirect.to]];
  // Everything else on github.com does not exist: no network, a clear error.
  const redirects: [string, string][] = [
    ...targeted,
    ['https://github.com/', 'file:///bestaat-niet-template-repo-test/'],
  ];
  const env: Record<string, string> = {
    ...Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => typeof e[1] === 'string')),
    GIT_TERMINAL_PROMPT: '0',
    GIT_CONFIG_COUNT: String(redirects.length),
  };
  redirects.forEach(([from, to], index) => {
    env[`GIT_CONFIG_KEY_${String(index)}`] = `url.${to}.insteadOf`;
    env[`GIT_CONFIG_VALUE_${String(index)}`] = from;
  });
  const result = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kit/check-migrations.mjs')], {
    cwd: root,
    encoding: 'utf8',
    env,
    timeout: 60_000,
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

const GREEN = '✓ check:migrations';
const MISSING = 'template.repository is missing or invalid in origin/main:.claude/gates.json';
const withTemplate = (repository: string) => ({ template: { repository } });

describe('template-repo/AC-8: check-migrations reads the template URL from origin/main:.claude/gates.json', () => {
  test('template-repo/AC-8: app, older added migration, no local template ref → the URL comes from origin/main, even when the worktree has another template.repository', () => {
    const { root, template } = appRepo({ main: withTemplate(REAL), work: withTemplate(LOCAL) });
    const result = runCli(root, { repo: REAL, to: template });

    expect(result.stderr).toBe('');
    expect(result.stdout).toContain(GREEN);
    expect(result.status).toBe(0);
  });

  test('template-repo/AC-8: a PR that removes the key from the worktree does not change the source', () => {
    const { root, template } = appRepo({ main: withTemplate(REAL), work: { paths: {} } });
    const result = runCli(root, { repo: REAL, to: template });

    expect(result.stdout).toContain(GREEN);
    expect(result.status).toBe(0);
  });

  test('template-repo/AC-8: the worktree alone is no source: the URL of the worktree is not used', () => {
    // Only the worktree repo is redirected; origin/main points to a repo that does not exist, so the fetch must fail.
    const { root, template } = appRepo({ main: withTemplate(REAL), work: withTemplate(LOCAL) });
    const result = runCli(root, { repo: LOCAL, to: template });

    expect(result.stderr).toContain(`https://github.com/${REAL}.git cannot be fetched`);
    expect(result.status).toBe(1);
  });

  test.each([
    { name: 'without template', main: { paths: {} } },
    { name: 'with only maintenance', main: { maintenance: { repository: REAL } } },
    { name: 'with template as text', main: { template: REAL } },
    { name: 'with template without owner/repo', main: { template: { repository: 'real' } } },
    { name: 'with an extra key in template', main: { template: { repository: REAL, x: 1 } } },
  ])(
    'template-repo/AC-8: origin/main $name → red with the message, even when the worktree has a valid key',
    ({ main }) => {
      const { root, template } = appRepo({ main, work: withTemplate(REAL) });
      const result = runCli(root, { repo: REAL, to: template });

      expect(result.stderr).toContain(MISSING);
      expect(result.stdout).not.toContain(GREEN);
      expect(result.status).toBe(1);
    },
  );

  test('template-repo/AC-8: origin/main without .claude/gates.json → red with the message', () => {
    const { root, template } = appRepo({ main: {}, work: withTemplate(REAL) });
    git(root, 'switch', '-q', 'main');
    git(root, 'rm', '-q', '.claude/gates.json');
    git(root, 'commit', '-q', '-m', 'gates removed');
    git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    git(root, 'switch', '-q', 'work');
    const result = runCli(root, { repo: REAL, to: template });

    expect(result.stderr).toContain(MISSING);
    expect(result.status).toBe(1);
  });
});

describe('template-repo/AC-8: the exception for the template stays on maintenance', () => {
  // A worktree with only `template` (no maintenance) is an app: an older added migration without a local template ref is
  // then "the template is needed and missing".
  test('template-repo/AC-8: an app with template but without maintenance is no template: templateMissing', () => {
    const { root } = appRepo({ main: withTemplate(REAL), work: withTemplate(REAL) });
    const verdict = migrationVerdict(root, 'origin/main', 'refs/remotes/template/main');

    expect(verdict.templateMissing).toBe(true);
    expect(verdict.errors.join('\n')).toContain(BETWEEN);
  });

  test('template-repo/AC-8: with maintenance (the template itself) no template ref is needed, also with a template key', () => {
    const gates = { maintenance: { repository: REAL }, template: { repository: REAL } };
    const { root } = appRepo({ main: gates, work: gates });
    const verdict = migrationVerdict(root, 'origin/main', 'refs/remotes/template/main');

    expect(verdict.templateMissing).toBe(false);
  });

  test('template-repo/AC-8: the template itself (maintenance present) fetches nothing and does not read origin/main:gates.json', () => {
    // Even without a template key on origin/main: maintenance in the worktree decides the exception, there is nothing to
    // fetch.
    const gates = { maintenance: { repository: REAL } };
    const { root } = appRepo({ main: gates, work: gates });
    const result = runCli(root, null);

    expect(result.stderr).not.toContain('template.repository');
    expect(result.stderr).not.toContain('cannot be fetched');
  });
});
