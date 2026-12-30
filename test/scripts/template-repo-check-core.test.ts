import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import * as checkCore from '../../scripts/kit/check-core.mjs';
import { exported, attemptQuery, ROOT } from '../rails/template-repo-kit';
import { expectAbsent } from '../support/absence';

// Spec template-repo (docs/template/specs/template-repo.md) AC-7: check-core fetches the template from
// `https://github.com/<template.repository>.git`, from the `gates.json` the script reads itself, and stays off in the
// template (maintenance equal to REPO). `templateUrl` is the pure function; the CLI really runs here, in a copy of the
// scripts with its own gates.json and a git config that redirects `https://github.com/…` to a local repo (no network).
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const FORK = 'acme/fork';
const OTHER = 'acme/other';

describe('template-repo/AC-7: templateUrl(gatesJson)', () => {
  const templateUrl = (gates: string) => attemptQuery(() => exported(checkCore, 'templateUrl')(gates));

  test('template-repo/AC-7: gives https://github.com/<template.repository>.git', () => {
    expect(templateUrl(JSON.stringify({ template: { repository: FORK } }))).toStrictEqual({
      value: `https://github.com/${FORK}.git`,
    });
  });

  test('template-repo/AC-7: a fork gets its own URL, also next to a maintenance line', () => {
    const gates = JSON.stringify({
      maintenance: { repository: 'acme/sjabloon' },
      template: { repository: 'acme/sjabloon' },
    });

    expect(templateUrl(gates)).toStrictEqual({ value: 'https://github.com/acme/sjabloon.git' });
  });

  test('template-repo/AC-7: maintenance alone is no source for the URL', () => {
    expect(templateUrl(JSON.stringify({ maintenance: { repository: FORK } })).error).toMatch(/template/);
  });

  test.each([
    { name: 'without template', gates: '{}' },
    { name: 'template as text', gates: JSON.stringify({ template: FORK }) },
    { name: 'template without repository', gates: JSON.stringify({ template: {} }) },
    { name: 'repository without owner', gates: JSON.stringify({ template: { repository: 'fork' } }) },
    { name: 'repository not text', gates: JSON.stringify({ template: { repository: 3 } }) },
    { name: 'template with extra key', gates: JSON.stringify({ template: { repository: FORK, x: 1 } }) },
    { name: 'not JSON', gates: '{ broken' },
  ])('template-repo/AC-7: $name throws', ({ gates }) => {
    const outcome = templateUrl(gates);

    expect(outcome.error, 'templateUrl should throw').toEqual(expect.any(String));
    expect(outcome).not.toHaveProperty('value');
  });
});

describe('template-repo/AC-7: isTemplateRepo stays on maintenance', () => {
  const isTemplateRepo = (gates: unknown, repository: string) =>
    exported(checkCore, 'isTemplateRepo')(JSON.stringify(gates), repository);

  test('template-repo/AC-7: maintenance equal to REPO → off, also without a valid template key', () => {
    expect(isTemplateRepo({ maintenance: { repository: 'acme/blueprint' } }, 'acme/blueprint')).toBe(true);
    expect(
      isTemplateRepo({ maintenance: { repository: 'acme/blueprint' }, template: 'broken' }, 'acme/blueprint'),
    ).toBe(true);
  });

  test('template-repo/AC-7: an app with template but without maintenance is not the template (the check stays on)', () => {
    expect(isTemplateRepo({ template: { repository: 'acme/blueprint' } }, 'acme/blueprint')).toBe(false);
  });
});

// The CLI -------------------------------------------------------------------------------------------------------------

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

interface Setup {
  gates: unknown;
  /** The repos for which `https://github.com/<repo>.git` points to the local template repo. */
  redirected?: string[];
}

interface Result {
  status: number | null;
  stdout: string;
  stderr: string;
}

// An app repo with a copy of scripts/kit and rails/hooks/lib (the guard runs the scripts of main), its own gates.json
// and the refs guard.yml sets (refs/guard/base and refs/guard/head, equal here). The "template" is a bare clone with
// branch main.
function runCheckCore({ gates, redirected = [] }: Setup, repo = 'acme/app'): Result {
  const root = mkdtempSync(path.join(tmpdir(), 'template-repo-check-core-'));
  dirs.push(root);
  for (const map of ['scripts/kit', 'rails/hooks/lib']) {
    mkdirSync(path.dirname(path.join(root, map)), { recursive: true });
    cpSync(path.join(ROOT, map), path.join(root, map), { recursive: true });
  }
  mkdirSync(path.join(root, '.claude'), { recursive: true });
  writeFileSync(path.join(root, '.claude/gates.json'), JSON.stringify(gates));
  mkdirSync(path.join(root, 'src/core'), { recursive: true });
  writeFileSync(path.join(root, 'src/core/a.ts'), 'export const a = 1;\n');
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'template');
  git(root, 'update-ref', 'refs/guard/base', 'HEAD');
  git(root, 'update-ref', 'refs/guard/head', 'HEAD');
  const bare = `${root}-blueprint.git`;
  dirs.push(bare);
  git(root, 'clone', '-q', '--bare', root, bare);
  const redirects: [string, string][] = [
    ...redirected.map((name): [string, string] => [`https://github.com/${name}.git`, bare]),
    // Everything else on github.com does not exist: no network, a clear error.
    ['https://github.com/', 'file:///does-not-exist-template-repo-test/'],
  ];
  const env: Record<string, string> = {
    ...Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => typeof e[1] === 'string')),
    REPO: repo,
    GIT_TERMINAL_PROMPT: '0',
    GIT_CONFIG_COUNT: String(redirects.length),
  };
  redirects.forEach(([from, to], index) => {
    env[`GIT_CONFIG_KEY_${String(index)}`] = `url.${to}.insteadOf`;
    env[`GIT_CONFIG_VALUE_${String(index)}`] = from;
  });
  delete env['GITHUB_STEP_SUMMARY'];
  const result = spawnSync(process.execPath, ['scripts/kit/check-core.mjs'], {
    cwd: root,
    encoding: 'utf8',
    env,
    timeout: 60_000,
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

const MISSING = '✗ check-core: template.repository is missing or invalid in .claude/gates.json';
const ANNOTATION = '::error title=check-core::template.repository is missing or invalid';

describe('template-repo/AC-7: the check-core CLI', () => {
  test('template-repo/AC-7: an app fetches the template from the URL in template.repository and is green', () => {
    const result = runCheckCore({ gates: { template: { repository: FORK } }, redirected: [FORK] });

    expect(result.stdout).toContain('✓ check-core');
    expect(result.status).toBe(0);
  });

  test('template-repo/AC-7: another template.repository is another URL (an unreachable one is red)', () => {
    const result = runCheckCore({ gates: { template: { repository: OTHER } }, redirected: [FORK] });

    expect(result.stdout).toContain(`https://github.com/${OTHER}.git cannot be fetched`);
    expect(result.status).toBe(1);
  });

  test.each([
    { name: 'without template', gates: { paths: {} } },
    {
      name: 'with only a maintenance line for another repo',
      gates: { maintenance: { repository: 'acme/blueprint' } },
    },
    { name: 'with template as text', gates: { template: FORK } },
    { name: 'with template without owner/repo', gates: { template: { repository: 'fork' } } },
    { name: 'with an extra key in template', gates: { template: { repository: FORK, extra: true } } },
  ])('template-repo/AC-7: an app $name is red with message and annotation, without fetching anything', ({ gates }) => {
    const result = runCheckCore({ gates, redirected: [FORK] });

    expect(result.stdout).toContain(MISSING);
    expect(result.stdout).toContain(ANNOTATION);
    expect(result.stdout).not.toContain('cannot be fetched');
    expect(result.status).toBe(1);
  });

  test('template-repo/AC-7: in the template (maintenance equal to REPO) it stays off, also without a template key', () => {
    const result = runCheckCore({ gates: { maintenance: { repository: 'acme/blueprint' } } }, 'acme/blueprint');

    expect(result.stdout).toMatch(/check-core: off in the template/);
    expect(result.stdout).not.toContain('✗');
    expect(result.status).toBe(0);
  });

  test('template-repo/AC-7: in the template it stays off, also with an invalid template key', () => {
    const result = runCheckCore(
      { gates: { maintenance: { repository: 'acme/blueprint' }, template: 'broken' } },
      'acme/blueprint',
    );

    expect(result.stdout).toMatch(/check-core: off in the template/);
    expect(result.status).toBe(0);
  });

  test('template-repo/AC-7: an app with template but without maintenance is not off (REPO equal to template.repository)', () => {
    const result = runCheckCore({ gates: { template: { repository: FORK } }, redirected: [FORK] }, FORK);

    expectAbsent(result.stdout, /off in the template/, {
      recognizes: ['check-core: off in the template itself (maintenance.repository, ADR 0040)', 'off in the template'],
      allows: ['✓ check-core: src/core/ and docs/template/ changed only through template merges'],
    });
    expect(result.stdout).toContain('✓ check-core');
    expect(result.status).toBe(0);
  });
});
