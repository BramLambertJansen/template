import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import * as checkCore from '../../scripts/kit/check-core.mjs';
import { exported, probeer, ROOT } from '../rails/template-repo-kit';
import { expectAbsent } from '../support/absence';

// Spec template-repo (docs/template/specs/template-repo.md) AC-7: check-core fetches the template from
// `https://github.com/<template.repository>.git`, from the `gates.json` the script reads itself, and stays off in the
// template (onderhoud equal to REPO). `templateUrl` is the pure function; the CLI really runs here, in a copy of the
// scripts with its own gates.json and a git config that redirects `https://github.com/…` to a local repo (no network).
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const FORK = 'acme/fork';
const ANDER = 'acme/other';

describe('template-repo/AC-7: templateUrl(gatesJson)', () => {
  const templateUrl = (gates: string) => probeer(() => exported(checkCore, 'templateUrl')(gates));

  test('template-repo/AC-7: gives https://github.com/<template.repository>.git', () => {
    expect(templateUrl(JSON.stringify({ template: { repository: FORK } }))).toStrictEqual({
      waarde: `https://github.com/${FORK}.git`,
    });
  });

  test('template-repo/AC-7: a fork gets its own URL, also next to an onderhoud line', () => {
    const gates = JSON.stringify({
      onderhoud: { repository: 'acme/blueprint' },
      template: { repository: 'acme/blueprint' },
    });

    expect(templateUrl(gates)).toStrictEqual({ waarde: 'https://github.com/acme/blueprint.git' });
  });

  test('template-repo/AC-7: onderhoud alone is no source for the URL', () => {
    expect(templateUrl(JSON.stringify({ onderhoud: { repository: FORK } })).fout).toMatch(/template/);
  });

  test.each([
    { naam: 'without template', gates: '{}' },
    { naam: 'template as text', gates: JSON.stringify({ template: FORK }) },
    { naam: 'template without repository', gates: JSON.stringify({ template: {} }) },
    { naam: 'repository without owner', gates: JSON.stringify({ template: { repository: 'fork' } }) },
    { naam: 'repository not text', gates: JSON.stringify({ template: { repository: 3 } }) },
    { naam: 'template with extra key', gates: JSON.stringify({ template: { repository: FORK, x: 1 } }) },
    { naam: 'not JSON', gates: '{ broken' },
  ])('template-repo/AC-7: $naam throws', ({ gates }) => {
    const uitkomst = templateUrl(gates);

    expect(uitkomst.fout, 'templateUrl should throw').toEqual(expect.any(String));
    expect(uitkomst).not.toHaveProperty('waarde');
  });
});

describe('template-repo/AC-7: isTemplateRepo stays on onderhoud', () => {
  const isTemplateRepo = (gates: unknown, repository: string) =>
    exported(checkCore, 'isTemplateRepo')(JSON.stringify(gates), repository);

  test('template-repo/AC-7: onderhoud equal to REPO → off, also without a valid template key', () => {
    expect(isTemplateRepo({ onderhoud: { repository: 'acme/blueprint' } }, 'acme/blueprint')).toBe(true);
    expect(isTemplateRepo({ onderhoud: { repository: 'acme/blueprint' }, template: 'broken' }, 'acme/blueprint')).toBe(
      true,
    );
  });

  test('template-repo/AC-7: an app with template but without onderhoud is not the template (the check stays on)', () => {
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

interface Opzet {
  gates: unknown;
  /** The repos for which `https://github.com/<repo>.git` points to the local template repo. */
  omgeleid?: string[];
}

interface Uitslag {
  status: number | null;
  stdout: string;
  stderr: string;
}

// An app repo with a copy of scripts/kit and rails/hooks/lib (the guard runs the scripts of main), its own gates.json
// and the refs guard.yml sets (refs/guard/base and refs/guard/head, equal here). The "template" is a bare clone with
// branch main.
function draaiCheckCore({ gates, omgeleid = [] }: Opzet, repo = 'acme/app'): Uitslag {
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
  const omleidingen: [string, string][] = [
    ...omgeleid.map((naam): [string, string] => [`https://github.com/${naam}.git`, bare]),
    // Everything else on github.com does not exist: no network, a clear error.
    ['https://github.com/', 'file:///does-not-exist-template-repo-test/'],
  ];
  const env: Record<string, string> = {
    ...Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => typeof e[1] === 'string')),
    REPO: repo,
    GIT_TERMINAL_PROMPT: '0',
    GIT_CONFIG_COUNT: String(omleidingen.length),
  };
  omleidingen.forEach(([van, naar], index) => {
    env[`GIT_CONFIG_KEY_${String(index)}`] = `url.${naar}.insteadOf`;
    env[`GIT_CONFIG_VALUE_${String(index)}`] = van;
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

const ONTBREEKT = '✗ check-core: template.repository is missing or invalid in .claude/gates.json';
const ANNOTATIE = '::error title=check-core::template.repository is missing or invalid';

describe('template-repo/AC-7: the check-core CLI', () => {
  test('template-repo/AC-7: an app fetches the template from the URL in template.repository and is green', () => {
    const uitslag = draaiCheckCore({ gates: { template: { repository: FORK } }, omgeleid: [FORK] });

    expect(uitslag.stdout).toContain('✓ check-core');
    expect(uitslag.status).toBe(0);
  });

  test('template-repo/AC-7: another template.repository is another URL (an unreachable one is red)', () => {
    const uitslag = draaiCheckCore({ gates: { template: { repository: ANDER } }, omgeleid: [FORK] });

    expect(uitslag.stdout).toContain(`https://github.com/${ANDER}.git cannot be fetched`);
    expect(uitslag.status).toBe(1);
  });

  test.each([
    { naam: 'without template', gates: { paden: {} } },
    {
      naam: 'with only an onderhoud line for another repo',
      gates: { onderhoud: { repository: 'acme/blueprint' } },
    },
    { naam: 'with template as text', gates: { template: FORK } },
    { naam: 'with template without owner/repo', gates: { template: { repository: 'fork' } } },
    { naam: 'with an extra key in template', gates: { template: { repository: FORK, extra: true } } },
  ])('template-repo/AC-7: an app $naam is red with message and annotation, without fetching anything', ({ gates }) => {
    const uitslag = draaiCheckCore({ gates, omgeleid: [FORK] });

    expect(uitslag.stdout).toContain(ONTBREEKT);
    expect(uitslag.stdout).toContain(ANNOTATIE);
    expect(uitslag.stdout).not.toContain('cannot be fetched');
    expect(uitslag.status).toBe(1);
  });

  test('template-repo/AC-7: in the template (onderhoud equal to REPO) it stays off, also without a template key', () => {
    const uitslag = draaiCheckCore({ gates: { onderhoud: { repository: 'acme/blueprint' } } }, 'acme/blueprint');

    expect(uitslag.stdout).toMatch(/check-core: off in the template/);
    expect(uitslag.stdout).not.toContain('✗');
    expect(uitslag.status).toBe(0);
  });

  test('template-repo/AC-7: in the template it stays off, also with an invalid template key', () => {
    const uitslag = draaiCheckCore(
      { gates: { onderhoud: { repository: 'acme/blueprint' }, template: 'broken' } },
      'acme/blueprint',
    );

    expect(uitslag.stdout).toMatch(/check-core: off in the template/);
    expect(uitslag.status).toBe(0);
  });

  test('template-repo/AC-7: an app with template but without onderhoud is not off (REPO equal to template.repository)', () => {
    const uitslag = draaiCheckCore({ gates: { template: { repository: FORK } }, omgeleid: [FORK] }, FORK);

    expectAbsent(uitslag.stdout, /off in the template/, {
      recognizes: ['check-core: off in the template itself (onderhoud.repository, ADR 0040)', 'off in the template'],
      allows: ['✓ check-core: src/core/ and docs/template/ changed only through template merges'],
    });
    expect(uitslag.stdout).toContain('✓ check-core');
    expect(uitslag.status).toBe(0);
  });
});
