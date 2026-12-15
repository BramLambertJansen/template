import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { AppInitError, planAppInit } from '../../scripts/kit/app-init.mjs';
import { ROOT } from '../rails/template-repo-kit';

// Spec template-repo (docs/template/specs/template-repo.md) AC-9: `app:init` reads `template.repository` from the
// gates.json of the fresh copy, removes the onderhoud line if it belongs exactly to that repo, writes the origin line of
// the README with that value and stops without the key. The repos here are made up; there is no literal template in
// this test.
const TEMPLATE = 'acme/blueprint';
const FORK = 'acme/fork-of-blueprint';
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const FILES: Readonly<Record<string, string>> = {
  'package.json': '{\n  "name": "app-template",\n  "type": "module"\n}\n',
  'README.md':
    '# App-template\n\nFoundation for apps.\n\n## Starting a new app\n\nSetup.\n\n## Running locally\n\nStart.\n',
  'CHANGELOG.md': '# Changelog\n\n## [Unreleased]\n\n- Template.\n\n## [0.1.0]\n\n- Base.\n',
  'src/shared/app.ts': "export const APP_NAME = 'App-template';\n",
  'src/web/index.html': '<!doctype html><html lang="nl"><head><title>App-template</title></head></html>\n',
  '.github/CODEOWNERS': '/AGENTS.md                @bramlambertjansen\n',
};

const onderhoudRegel = (repository: string) => `  "onderhoud": { "repository": "${repository}" },\n`;
const templateRegel = (repository: string) => `  "template": { "repository": "${repository}" },\n`;

/**
 * A gates.json in the shape of the real one: the template line in its own place, not adjacent to the onderhoud line.
 * `null` leaves the line out.
 */
function gatesTekst(opties: { template: string | null; onderhoud: string | null }): string {
  return [
    '{\n',
    '  "$comment": "Example",\n',
    opties.template === null ? '' : templateRegel(opties.template),
    '  "paden": {\n    "AGENTS.md": { "besluit": "eigenaar" },\n    "src/**": { "besluit": "agent" }\n  },\n',
    opties.onderhoud === null ? '' : onderhoudRegel(opties.onderhoud),
    '  "merge": "niet-kritiek",\n',
    '  "goedkeurders": ["bramlambertjansen"]\n',
    '}\n',
  ].join('');
}

function kopie(gates: string | null): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'template-repo-app-init-'));
  dirs.push(dir);
  const files = gates === null ? FILES : { ...FILES, '.claude/gates.json': gates };
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), content);
  }
  return dir;
}

const options = { slug: 'timesheets', name: 'Timesheets', sha: 'abc1234' };

function changed(plan: { pad: string; inhoud: string }[], file: string): string {
  const found = plan.find((change) => change.pad === file);
  if (found === undefined) throw new Error(`${file} not in the plan`);
  return found.inhoud;
}

/** The plan, or a failed assertion with the message if planAppInit throws (a test on a plan should not crash there). */
function planVan(dir: string, opties: Parameters<typeof planAppInit>[1]): { pad: string; inhoud: string }[] {
  try {
    return planAppInit(dir, opties);
  } catch (error) {
    expect(error instanceof Error ? error.message : String(error), 'planAppInit throws').toBe('');
    return [];
  }
}

// CHANGED (english-conversion-docs/AC-24): app:init writes the English origin sentence; was `Gebouwd op […]`.
const herkomst = (repository: string) => `Built on [${repository}](https://github.com/${repository}).`;

describe('template-repo/AC-9: planAppInit follows template.repository', () => {
  test('template-repo/AC-9: the template line stays, the onderhoud line with the same repo goes, the rest is byte for byte equal', () => {
    const gates = gatesTekst({ template: TEMPLATE, onderhoud: TEMPLATE });
    const plan = planVan(kopie(gates), options);
    const na = changed(plan, '.claude/gates.json');

    expect(na).toBe(gates.replace(onderhoudRegel(TEMPLATE), ''));
    expect(na).toContain(templateRegel(TEMPLATE));
    expect(JSON.parse(na)).toMatchObject({ template: { repository: TEMPLATE } });
    expect(JSON.parse(na)).not.toHaveProperty('onderhoud');
  });

  test('template-repo/AC-9: the README line names template.repository', () => {
    const plan = planVan(kopie(gatesTekst({ template: TEMPLATE, onderhoud: TEMPLATE })), options);

    expect(changed(plan, 'README.md').split('\n').slice(0, 3)).toStrictEqual(['# Timesheets', '', herkomst(TEMPLATE)]);
  });

  test('template-repo/AC-9: with another repo in template (a fork) everything follows that repo', () => {
    const gates = gatesTekst({ template: FORK, onderhoud: FORK });
    const plan = planVan(kopie(gates), options);
    const na = changed(plan, '.claude/gates.json');

    expect(na).toBe(gates.replace(onderhoudRegel(FORK), ''));
    expect(na).toContain(templateRegel(FORK));
    expect(changed(plan, 'README.md')).toContain(herkomst(FORK));
    expect(changed(plan, 'README.md')).not.toContain(TEMPLATE);
    expect(plan.map((change) => change.inhoud).join('\n')).not.toContain(TEMPLATE);
  });

  test('template-repo/AC-9: an app (only template, no onderhoud) leaves gates.json alone and names template.repository in the README', () => {
    const plan = planVan(kopie(gatesTekst({ template: FORK, onderhoud: null })), options);

    expect(plan.map((change) => change.pad)).not.toContain('.claude/gates.json');
    expect(changed(plan, 'README.md')).toContain(herkomst(FORK));
  });

  test('template-repo/AC-9: with --owner the template line stays and goedkeurders follows the handle', () => {
    const plan = planVan(kopie(gatesTekst({ template: FORK, onderhoud: FORK })), {
      ...options,
      owner: 'acme/admins',
    });
    const na = changed(plan, '.claude/gates.json');

    expect(na).toContain(templateRegel(FORK));
    expect(JSON.parse(na)).toMatchObject({ template: { repository: FORK }, goedkeurders: ['acme/admins'] });
    expect(JSON.parse(na)).not.toHaveProperty('onderhoud');
  });

  test('template-repo/AC-9: without template it stops with .claude/gates.json: template.repository is missing', () => {
    const dir = kopie(gatesTekst({ template: null, onderhoud: TEMPLATE }));

    expect(() => planAppInit(dir, options)).toThrow(AppInitError);
    expect(() => planAppInit(dir, options)).toThrow('.claude/gates.json: template.repository is missing');
  });

  test('template-repo/AC-9: without template and without onderhoud it stops too, with and without --owner', () => {
    const dir = kopie(gatesTekst({ template: null, onderhoud: null }));

    expect(() => planAppInit(dir, options)).toThrow('.claude/gates.json: template.repository is missing');
    expect(() => planAppInit(dir, { ...options, owner: 'acme/admins' })).toThrow(
      '.claude/gates.json: template.repository is missing',
    );
  });

  test('template-repo/AC-9: a template in the wrong shape stops it too', () => {
    const gates = gatesTekst({ template: null, onderhoud: null }).replace(
      '  "paden"',
      '  "template": { "repository": "no-owner" },\n  "paden"',
    );

    expect(() => planAppInit(kopie(gates), options)).toThrow(/template/);
  });

  test('template-repo/AC-9: an onderhoud line for another repo than template.repository gives the existing error', () => {
    const dir = kopie(gatesTekst({ template: TEMPLATE, onderhoud: FORK }));

    expect(() => planAppInit(dir, options)).toThrow(/maintenance line/);
  });

  test('template-repo/AC-9: stops before anything is in the plan: nothing changes on disk', () => {
    const gates = gatesTekst({ template: null, onderhoud: TEMPLATE });
    const dir = kopie(gates);

    expect(() => planAppInit(dir, options)).toThrow();
    expect(readFileSync(path.join(dir, 'package.json'), 'utf8')).toContain('"name": "app-template"');
    expect(readFileSync(path.join(dir, '.claude/gates.json'), 'utf8')).toBe(gates);
  });
});

describe('template-repo/AC-9: the app:init CLI', () => {
  // A copy with the real scripts (app-init imports codeowners, padtabel, rolhek and the template version) and a remote
  // `template/main`, so that the script reaches the gates.json.
  function cli(gates: string, args: string[] = []) {
    const dir = kopie(gates);
    for (const map of ['scripts/kit', 'rails/hooks/lib', 'src/core/shared']) {
      mkdirSync(path.dirname(path.join(dir, map)), { recursive: true });
      cpSync(path.join(ROOT, map), path.join(dir, map), { recursive: true });
    }
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir });
    execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'add', '-A'], { cwd: dir });
    execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '-q', '-m', 'x'], {
      cwd: dir,
    });
    execFileSync('git', ['update-ref', 'refs/remotes/template/main', 'HEAD'], { cwd: dir });
    const result = spawnSync(process.execPath, ['scripts/kit/app-init.mjs', 'timesheets', 'Timesheets', ...args], {
      cwd: dir,
      encoding: 'utf8',
    });
    return { dir, status: result.status, stdout: result.stdout, stderr: result.stderr };
  }

  test('template-repo/AC-9: without template the CLI stops with the message and writes nothing', () => {
    const gates = gatesTekst({ template: null, onderhoud: TEMPLATE });
    const uitslag = cli(gates);

    expect(uitslag.stderr).toContain('✗ app:init: .claude/gates.json: template.repository is missing');
    expect(uitslag.status).toBe(1);
    expect(readFileSync(path.join(uitslag.dir, '.claude/gates.json'), 'utf8')).toBe(gates);
    expect(readFileSync(path.join(uitslag.dir, 'package.json'), 'utf8')).toContain('"name": "app-template"');
  });

  test('template-repo/AC-9: the CLI writes the origin line for a fork and leaves template in place', () => {
    const gates = gatesTekst({ template: FORK, onderhoud: FORK });
    const uitslag = cli(gates);

    expect(uitslag.stderr).toBe('');
    expect(uitslag.status).toBe(0);
    expect(readFileSync(path.join(uitslag.dir, 'README.md'), 'utf8')).toContain(herkomst(FORK));
    expect(readFileSync(path.join(uitslag.dir, '.claude/gates.json'), 'utf8')).toBe(
      gates.replace(onderhoudRegel(FORK), ''),
    );
  });
});
