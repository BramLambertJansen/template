// Shared helpers for the tests of spec template-release (docs/template/specs/template-release.md, AC-2 and AC-3); not
// a test itself. The script under test (`scripts/kit/template-release.mjs`) is not imported and not typed in advance:
// a missing script is a failed assertion with a clear message, not an import or type error. Everything runs without
// network, in temporary directories.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect } from 'vitest';
import { maintenanceOf } from '../../rails/hooks/lib/path-table.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

export const ROOT = path.join(import.meta.dirname, '../..');
export const RELEASE_SCRIPT = path.join(ROOT, 'scripts/kit/template-release.mjs');
export const REPOSITORY = 'acme/template';
export const UNRELEASED_SENTENCE = 'Changes not yet released are kept as fragments in `docs/template-changelog.d/`.';
export const VERSION_FILE = 'src/core/shared/template-version.ts';
export const CHANGELOG = 'docs/template-changelog.md';
export const FRAGMENTS = 'docs/template-changelog.d';

/** The message with which `maintenanceOf` (rails/hooks/lib/path-table.mjs) refuses an invalid shape of `maintenance`. */
export function maintenanceMessage(value: unknown): string {
  try {
    maintenanceOf(value);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return expect.fail('maintenanceOf does not throw on an invalid shape');
}

// --- temporary directories and files ---------------------------------------------------------------------------------

const dirs: string[] = [];

export function temporaryDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), `${prefix}-`));
  dirs.push(dir);
  return dir;
}

/** For `afterEach`. */
export function cleanUp(): void {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
}

export function write(root: string, files: Record<string, string>): void {
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
}

export function read(root: string, file: string): string {
  return readFileSync(path.join(root, file), 'utf8');
}

export function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

/** All files under `root` (without `.git`), relative path to content. */
function filesUnder(root: string, rel = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const entry of readdirSync(path.join(root, rel), { withFileTypes: true })) {
    const filePath = path.join(rel, entry.name);
    if (rel === '' && entry.name === '.git') continue;
    if (entry.isDirectory()) Object.assign(out, filesUnder(root, filePath));
    else out[filePath] = readFileSync(path.join(root, filePath), 'utf8');
  }
  return out;
}

/** The complete state of a directory without git: names and content. */
export function dirContent(root: string): Record<string, string> {
  return filesUnder(root);
}

// --- running a script ------------------------------------------------------------------------------------------------

export interface Outcome {
  status: number | null;
  stdout: string;
  stderr: string;
  /** stdout and stderr together; the spec leaves open which stream a line uses. */
  out: string;
}

/** Runs a script of the developer in `cwd`; a missing script is a failed assertion. */
export function run(script: string, args: string[], options: { cwd: string }): Outcome {
  const name = path.relative(ROOT, script);
  if (!existsSync(script))
    return expect.fail(`${name} does not exist: the developer builds it (spec template-release)`);
  const env = { ...process.env };
  Reflect.deleteProperty(env, 'GITHUB_ACTIONS');
  const result = spawnSync('node', [script, ...args], { cwd: options.cwd, env, encoding: 'utf8' });
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
    out: `${result.stdout}${result.stderr}`,
  };
}

/** Imports a script in its own node process with `cwd` as working directory: a script acting on import changes it. */
export function importModule(script: string, cwd: string): Outcome {
  const name = path.relative(ROOT, script);
  if (!existsSync(script))
    return expect.fail(`${name} does not exist: the developer builds it (spec template-release)`);
  const env = { ...process.env };
  Reflect.deleteProperty(env, 'GITHUB_ACTIONS');
  const code = `await import(${JSON.stringify(pathToFileURL(script).href)});`;
  const result = spawnSync('node', ['--input-type=module', '-e', code], { cwd, env, encoding: 'utf8' });
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
    out: `${result.stdout}${result.stderr}`,
  };
}

/** Imports a module of the developer; if it is missing, every call gets a failed assertion. */
export async function loadModule<T extends object>(script: string, empty: T): Promise<T> {
  if (existsSync(script))
    return unsafeCast<T>(await import(pathToFileURL(script).href), 'dynamic import; the shape is in T');
  return empty;
}

// --- the changelog of the template ---------------------------------------------------------------------------------

export interface Release {
  version: string;
  date: string;
  notes: string[];
}

/** A changelog with an empty `[Unreleased]` and the releases, newest first. */
export function changelogText(releases: readonly Release[]): string {
  const sections = releases.map(({ version, date, notes }) => {
    const update = notes.length === 0 ? [] : ['### When updating', '', ...notes.map((n) => `- ${n}`), ''];
    return [`## [${version}] - ${date}`, '', '### Added', '', `- Change in ${version}.`, '', ...update];
  });
  return [
    '# Changes of the template',
    '',
    'Introduction.',
    '',
    '## [Unreleased]',
    '',
    UNRELEASED_SENTENCE,
    '',
    ...sections.flat(),
  ].join('\n');
}

export function versionText(version: string): string {
  return `// The version of the template.\nexport const TEMPLATE_VERSION = '${version}';\n`;
}

export const GATES_TEMPLATE = JSON.stringify({
  maintenance: { repository: REPOSITORY },
  template: { repository: REPOSITORY },
});
export const GATES_APP = JSON.stringify({ template: { repository: REPOSITORY } });
