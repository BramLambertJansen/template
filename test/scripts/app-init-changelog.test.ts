import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { APP_STUB, planAppInit } from '../../scripts/kit/app-init.mjs';
import { TEMPLATE_VERSION } from '../../src/core/shared/template-version.ts';

// Spec release-versie (docs/template/specs/release-versie.md), AC-4 and AC-5: app:init rewrites the app's CHANGELOG.md
// with the template version and commit, leaves docs/template-changelog.md alone, and stops with a message that names the
// file when src/core/shared/template-version.ts is missing. The script imports the version from the source file next to
// itself; planAppInit reads no version file and no change list of the template in the app directory, and therefore also
// works on the input of an older template.
const ROOT = path.join(import.meta.dirname, '../..');
const VERSION_FILE = 'src/core/shared/template-version.ts';
const TEMPLATE_CHANGELOG = '# Wijzigingen van de template\n\n## [Unreleased]\n\n## [0.1.0] - 2026-11-15\n\n- Basis.\n';
const FILES: Readonly<Record<string, string>> = {
  'package.json': '{\n  "name": "app-template",\n  "type": "module"\n}\n',
  'README.md':
    '# App-template\n\nFundering voor apps.\n\n## Nieuwe app starten\n\nSetup.\n\n## Lokaal draaien\n\nStart.\n',
  'CHANGELOG.md': '# Changelog\n\nDe wijzigingen van de template staan in docs/template-changelog.md.\n',
  'docs/template-changelog.md': TEMPLATE_CHANGELOG,
  // CHANGED (spec app-agentregels, R-TEST-02): the template delivers `docs/app.md` as a stub and `app:init` rewrites it.
  'docs/app.md': APP_STUB,
  'src/shared/app.ts': "export const APP_NAME = 'App-template';\n",
  'src/web/index.html': '<!doctype html><html lang="nl"><head><title>App-template</title></head></html>\n',
  // CHANGED (spec template-repo, AC-9): `app:init` reads `template.repository` from gates.json and stops without it.
  '.claude/gates.json': '{\n  "template": { "repository": "BramLambertJansen/template" }\n}\n',
};
// The modules the script needs as a CLI, without the version file.
// CHANGED (english-conversion-expand/AC-26): app-init imports rails/hooks/lib/bilingual.mjs (deel J); it goes along in the copy.
const MODULES = [
  'scripts/kit/app-init.mjs',
  'scripts/kit/codeowners.mjs',
  'rails/hooks/lib/padtabel.mjs',
  'rails/hooks/lib/bilingual.mjs',
];
const options = { slug: 'urenregistratie', name: 'Urenregistratie', sha: 'abc1234' };
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function copy(files: Readonly<Record<string, string>> = FILES): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'app-init-changelog-'));
  dirs.push(dir);
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), content);
  }
  return dir;
}

function changelogOf(plan: { pad: string; inhoud: string }[]): string {
  const found = plan.find((change) => change.pad === 'CHANGELOG.md');
  if (found === undefined) throw new Error('CHANGELOG.md not in the plan');
  return found.inhoud;
}

function git(cwd: string, args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', ...args], {
    cwd,
    encoding: 'utf8',
  }).trim();
}

// A linked app repo just before app:init: the template input, the script itself and the ref template/main.
function repo(modules: readonly string[]): string {
  const dir = copy();
  for (const file of modules) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    cpSync(path.join(ROOT, file), path.join(dir, file));
  }
  git(dir, ['init', '-q', '-b', 'main']);
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'template']);
  git(dir, ['update-ref', 'refs/remotes/template/main', 'HEAD']);
  return dir;
}

function cli(dir: string) {
  return spawnSync(process.execPath, ['scripts/kit/app-init.mjs', 'urenregistratie', 'Urenregistratie'], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 30_000,
  });
}

test('release-versie/AC-4: the plan rewrites CHANGELOG.md with [Unreleased] and the start line with version and SHA', () => {
  const plan = planAppInit(copy(), options);

  expect(changelogOf(plan)).toBe(
    `# Changelog\n\n## [Unreleased]\n\n- Started from template v${TEMPLATE_VERSION} (abc1234).\n`,
  );
});

test('release-versie/AC-4: the lines of the template disappear from CHANGELOG.md of the app', () => {
  const oud = '# Changelog\n\n## [Unreleased]\n\n- Template-regel.\n\n## [0.0.9] - 2026-01-01\n\n- Oude regel.\n';
  const changelog = changelogOf(planAppInit(copy({ ...FILES, 'CHANGELOG.md': oud }), options));

  expect(changelog).not.toContain('Template-regel');
  expect(changelog).not.toContain('Oude regel');
  expect(changelog.split('\n').filter((line) => line.startsWith('- '))).toStrictEqual([
    `- Started from template v${TEMPLATE_VERSION} (abc1234).`,
  ]);
});

test('release-versie/AC-4: docs/template-changelog.md is not in the plan', () => {
  const paden = planAppInit(copy(), options).map((change) => change.pad);

  expect(paden).toStrictEqual([
    'package.json',
    'README.md',
    'CHANGELOG.md',
    'docs/app.md',
    'src/shared/app.ts',
    'src/web/index.html',
  ]);
  expect(paden).not.toContain('docs/template-changelog.md');
});

test('release-versie/AC-4: the version comes from the source file next to the script, not from the app directory', () => {
  const dir = copy({ ...FILES, [VERSION_FILE]: "export const TEMPLATE_VERSION = '9.9.9';\n" });

  const changelog = changelogOf(planAppInit(dir, options));

  expect(changelog).toContain(`template v${TEMPLATE_VERSION} (abc1234)`);
  expect(changelog).not.toContain('9.9.9');
});

test('release-versie/AC-5: the input of an older template (without version file and without template changelog) works', () => {
  const oud: Record<string, string> = {
    ...FILES,
    'CHANGELOG.md': '# Changelog\n\nUitleg.\n\n## [Unreleased]\n\n### Gewijzigd\n\n- Een regel van de oude template.\n',
  };
  delete oud['docs/template-changelog.md'];
  const dir = copy(oud);

  const plan = planAppInit(dir, options);

  expect(plan.map((change) => change.pad)).toContain('CHANGELOG.md');
  expect(changelogOf(plan)).toContain(`- Started from template v${TEMPLATE_VERSION} (abc1234).`);
  expect(changelogOf(plan)).not.toContain('oude template');
});

test('release-versie/AC-4: as a CLI app:init writes the start line and docs/template-changelog.md stays the same', () => {
  const dir = repo([...MODULES, VERSION_FILE]);
  const sha = git(dir, ['rev-parse', '--short', 'template/main']);

  const result = cli(dir);

  expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
  expect(readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8')).toBe(
    `# Changelog\n\n## [Unreleased]\n\n- Started from template v${TEMPLATE_VERSION} (${sha}).\n`,
  );
  expect(readFileSync(path.join(dir, 'docs/template-changelog.md'), 'utf8')).toBe(TEMPLATE_CHANGELOG);
  // CHANGED (spec app-agentregels, R-TEST-02): under `docs/` only `docs/app.md` changes (was: nothing).
  expect(git(dir, ['status', '--porcelain', '--', 'docs'])).toBe('M docs/app.md');
  expect(readFileSync(path.join(dir, 'package.json'), 'utf8')).toContain('"name": "urenregistratie"');
});

test('release-versie/AC-4: without src/core/shared/template-version.ts the CLI stops with a message that names the file', () => {
  const dir = repo(MODULES);

  const result = cli(dir);

  expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(1);
  expect(result.stderr).toContain(VERSION_FILE);
  expect(result.stdout).toBe('');
  expect(git(dir, ['status', '--porcelain'])).toBe('');
});

/** A linked copy whose template has a LICENSE. */
function repoWithLicence(): string {
  const dir = repo([...MODULES, VERSION_FILE]);
  writeFileSync(path.join(dir, 'LICENSE'), 'MIT License\n');
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'licence']);
  git(dir, ['update-ref', 'refs/remotes/template/main', 'HEAD']);
  return dir;
}

// Owner decision of 25 December 2026 (ticket 45): the MIT licence covers the template, an app chooses its own.
test('app:init removes the LICENSE of the template from a new app, and a dry run leaves it', () => {
  const dir = repoWithLicence();
  const dry = spawnSync(process.execPath, ['scripts/kit/app-init.mjs', 'uren', 'Uren', '--dry-run'], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 30_000,
  });
  expect(dry.stdout).toContain('(dry-run) ✓ LICENSE (removed: it covers the template)');
  expect(existsSync(path.join(dir, 'LICENSE'))).toBe(true);

  const result = cli(dir);

  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('✓ LICENSE (removed: it covers the template)');
  expect(existsSync(path.join(dir, 'LICENSE'))).toBe(false);
});

test('app:init leaves a LICENSE that the app already chose', () => {
  const dir = repoWithLicence();
  writeFileSync(path.join(dir, 'LICENSE'), 'All rights reserved\n');

  const result = cli(dir);

  expect(result.status, result.stderr).toBe(0);
  expect(readFileSync(path.join(dir, 'LICENSE'), 'utf8')).toBe('All rights reserved\n');
});

test('app:init works in a copy without a LICENSE and does not name it', () => {
  const result = cli(repo([...MODULES, VERSION_FILE]));

  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout.split('\n').filter((line) => line.includes('LICENSE'))).toStrictEqual([]);
});
