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
import { onderhoudVan } from '../../rails/hooks/lib/padtabel.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

export const ROOT = path.join(import.meta.dirname, '../..');
export const RELEASE_SCRIPT = path.join(ROOT, 'scripts/kit/template-release.mjs');
export const REPOSITORY = 'acme/template';
export const UNRELEASED_ZIN = 'Changes not yet released are kept as fragments in `docs/template-changelog.d/`.';
export const VERSIE_BESTAND = 'src/core/shared/template-version.ts';
export const CHANGELOG = 'docs/template-changelog.md';
export const FRAGMENTEN = 'docs/template-changelog.d';

/** The message with which `onderhoudVan` (rails/hooks/lib/padtabel.mjs) refuses an invalid shape of `onderhoud`. */
export function onderhoudMelding(waarde: unknown): string {
  try {
    onderhoudVan(waarde);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return expect.fail('onderhoudVan does not throw on an invalid shape');
}

// --- temporary directories and files ---------------------------------------------------------------------------------

const dirs: string[] = [];

export function tijdelijkeMap(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), `${prefix}-`));
  dirs.push(dir);
  return dir;
}

/** For `afterEach`. */
export function ruimOp(): void {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
}

export function schrijf(root: string, bestanden: Record<string, string>): void {
  for (const [file, inhoud] of Object.entries(bestanden)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), inhoud);
  }
}

export function lees(root: string, file: string): string {
  return readFileSync(path.join(root, file), 'utf8');
}

export function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

/** All files under `root` (without `.git`), relative path to content. */
function bestandenOnder(root: string, rel = ''): Record<string, string> {
  const uit: Record<string, string> = {};
  for (const entry of readdirSync(path.join(root, rel), { withFileTypes: true })) {
    const pad = path.join(rel, entry.name);
    if (rel === '' && entry.name === '.git') continue;
    if (entry.isDirectory()) Object.assign(uit, bestandenOnder(root, pad));
    else uit[pad] = readFileSync(path.join(root, pad), 'utf8');
  }
  return uit;
}

/** The complete state of a directory without git: names and content. */
export function mapInhoud(root: string): Record<string, string> {
  return bestandenOnder(root);
}

// --- running a script ------------------------------------------------------------------------------------------------

export interface Uitkomst {
  status: number | null;
  stdout: string;
  stderr: string;
  /** stdout and stderr together; the spec leaves open which stream a line uses. */
  uit: string;
}

/** Runs a script of the developer in `cwd`; a missing script is a failed assertion. */
export function draai(script: string, args: string[], opties: { cwd: string }): Uitkomst {
  const naam = path.relative(ROOT, script);
  if (!existsSync(script))
    return expect.fail(`${naam} does not exist: the developer builds it (spec template-release)`);
  const env = { ...process.env };
  Reflect.deleteProperty(env, 'GITHUB_ACTIONS');
  const resultaat = spawnSync('node', [script, ...args], { cwd: opties.cwd, env, encoding: 'utf8' });
  return {
    status: resultaat.status,
    stdout: resultaat.stdout,
    stderr: resultaat.stderr,
    uit: `${resultaat.stdout}${resultaat.stderr}`,
  };
}

/** Imports a script in its own node process with `cwd` as working directory: a script acting on import changes it. */
export function importeer(script: string, cwd: string): Uitkomst {
  const naam = path.relative(ROOT, script);
  if (!existsSync(script))
    return expect.fail(`${naam} does not exist: the developer builds it (spec template-release)`);
  const env = { ...process.env };
  Reflect.deleteProperty(env, 'GITHUB_ACTIONS');
  const code = `await import(${JSON.stringify(pathToFileURL(script).href)});`;
  const resultaat = spawnSync('node', ['--input-type=module', '-e', code], { cwd, env, encoding: 'utf8' });
  return {
    status: resultaat.status,
    stdout: resultaat.stdout,
    stderr: resultaat.stderr,
    uit: `${resultaat.stdout}${resultaat.stderr}`,
  };
}

/** Imports a module of the developer; if it is missing, every call gets a failed assertion. */
export async function laadModule<T extends object>(script: string, leeg: T): Promise<T> {
  if (existsSync(script))
    return unsafeCast<T>(await import(pathToFileURL(script).href), 'dynamic import; the shape is in T');
  return leeg;
}

// --- the changelog of the template ---------------------------------------------------------------------------------

export interface Release {
  versie: string;
  datum: string;
  notities: string[];
}

/** A changelog with an empty `[Unreleased]` and the releases, newest first. */
export function changelogTekst(releases: readonly Release[]): string {
  const secties = releases.map(({ versie, datum, notities }) => {
    const update = notities.length === 0 ? [] : ['### When updating', '', ...notities.map((n) => `- ${n}`), ''];
    return [`## [${versie}] - ${datum}`, '', '### Added', '', `- Change in ${versie}.`, '', ...update];
  });
  return [
    '# Changes of the template',
    '',
    'Introduction.',
    '',
    '## [Unreleased]',
    '',
    UNRELEASED_ZIN,
    '',
    ...secties.flat(),
  ].join('\n');
}

export function versieTekst(versie: string): string {
  return `// The version of the template.\nexport const TEMPLATE_VERSION = '${versie}';\n`;
}

export const GATES_TEMPLATE = JSON.stringify({
  onderhoud: { repository: REPOSITORY },
  template: { repository: REPOSITORY },
});
export const GATES_APP = JSON.stringify({ template: { repository: REPOSITORY } });
