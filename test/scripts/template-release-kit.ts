// Shared helpers for the tests of spec template-release (docs/template/specs/template-release.md, AC-1 to AC-10); not
// a test itself. The scripts the developer builds (`scripts/kit/template-release.mjs`,
// `scripts/kit/template-status.mjs`) are not imported and not typed in advance: a missing script is a failed assertion
// with a clear message, not an import or type error. Everything runs without network: temporary git repos, a local
// `template` remote and a git shim on PATH that refuses and records a network command.
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect } from 'vitest';
import { onderhoudVan } from '../../rails/hooks/lib/padtabel.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

export const ROOT = path.join(import.meta.dirname, '../..');
export const RELEASE_SCRIPT = path.join(ROOT, 'scripts/kit/template-release.mjs');
export const STATUS_SCRIPT = path.join(ROOT, 'scripts/kit/template-status.mjs');
export const REPOSITORY = 'acme/sjabloon';
export const ONREIKBAAR = 'file:///onbereikbaar/template.git';
export const UNRELEASED_ZIN = 'Nog niet uitgebrachte wijzigingen staan als fragment in `docs/template-changelog.d/`.';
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
  return expect.fail('onderhoudVan gooit niet bij een ongeldige vorm');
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

/** What makes a write in `.git` visible: file names (without the index) and the content of the small files. */
function gitInhoud(root: string): Record<string, string> {
  const uit: Record<string, string> = {};
  const loop = (rel: string): void => {
    for (const entry of readdirSync(path.join(root, '.git', rel), { withFileTypes: true })) {
      const pad = path.join(rel, entry.name);
      if (entry.isDirectory()) loop(pad);
      else if (entry.name !== 'index' && entry.name !== 'index.lock') {
        const klein = ['HEAD', 'config', 'packed-refs', 'FETCH_HEAD'].includes(entry.name);
        uit[`.git/${pad}`] = klein ? readFileSync(path.join(root, '.git', pad), 'utf8') : '';
      }
    }
  };
  loop('');
  return uit;
}

/** The complete state of a directory without git: names and content. */
export function mapInhoud(root: string): Record<string, string> {
  return bestandenOnder(root);
}

/** The state of a git worktree (spec AC-8): refs, `git status --porcelain`, worktree files and the names in `.git`. */
export function toestand(root: string): Record<string, unknown> {
  return {
    refs: git(root, 'for-each-ref'),
    status: git(root, 'status', '--porcelain'),
    werkmap: bestandenOnder(root),
    gitBestanden: gitInhoud(root),
  };
}

// --- the git shim ----------------------------------------------------------------------------------------------------

export interface Schim {
  env: NodeJS.ProcessEnv;
  /** The network commands the script tried (empty: none). */
  netwerkPogingen: () => string[];
}

/**
 * A `git` for PATH that refuses (exit 97) and records `fetch`, `pull`, `push`, `clone` and `ls-remote`, and passes
 * everything else on to the real git. The fixture setup uses the real git; only the script under test runs via this
 * shim.
 */
export function maakSchim(): Schim {
  const dir = tijdelijkeMap('git-schim');
  const logbestand = path.join(dir, 'netwerk.log');
  const echt = (process.env['PATH'] ?? '')
    .split(path.delimiter)
    .map((map) => path.join(map, 'git'))
    .find((kandidaat) => existsSync(kandidaat));
  if (echt === undefined) throw new Error('git staat niet op PATH');
  const bin = path.join(dir, 'bin');
  mkdirSync(bin);
  const schim = path.join(bin, 'git');
  writeFileSync(
    schim,
    [
      '#!/bin/sh',
      'for a in "$@"; do',
      '  case "$a" in',
      `    fetch|pull|push|clone|ls-remote) echo "$a" >> '${logbestand}'; echo "netwerkcommando in een alleen-lezen script: $a" >&2; exit 97;;`,
      '  esac',
      'done',
      `exec '${echt}' "$@"`,
      '',
    ].join('\n'),
  );
  chmodSync(schim, 0o755);
  const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env['PATH'] ?? ''}` };
  Reflect.deleteProperty(env, 'GITHUB_ACTIONS');
  return {
    env,
    netwerkPogingen: () => (existsSync(logbestand) ? readFileSync(logbestand, 'utf8').split('\n').filter(Boolean) : []),
  };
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
export function draai(script: string, args: string[], opties: { cwd: string; env?: NodeJS.ProcessEnv }): Uitkomst {
  const naam = path.relative(ROOT, script);
  if (!existsSync(script)) return expect.fail(`${naam} bestaat niet: de developer bouwt het (spec template-release)`);
  const env = opties.env ?? { ...process.env };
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
  if (!existsSync(script)) return expect.fail(`${naam} bestaat niet: de developer bouwt het (spec template-release)`);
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
    return unsafeCast<T>(await import(pathToFileURL(script).href), 'dynamische import; de vorm staat in T');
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
    const update = notities.length === 0 ? [] : ['### Bij een update', '', ...notities.map((n) => `- ${n}`), ''];
    return [`## [${versie}] - ${datum}`, '', '### Toegevoegd', '', `- Wijziging in ${versie}.`, '', ...update];
  });
  return [
    '# Wijzigingen van de template',
    '',
    'Inleiding.',
    '',
    '## [Unreleased]',
    '',
    UNRELEASED_ZIN,
    '',
    ...secties.flat(),
  ].join('\n');
}

export function versieTekst(versie: string): string {
  return `// De versie van de template.\nexport const TEMPLATE_VERSION = '${versie}';\n`;
}

export const GATES_TEMPLATE = JSON.stringify({
  onderhoud: { repository: REPOSITORY },
  template: { repository: REPOSITORY },
});
export const GATES_APP = JSON.stringify({ template: { repository: REPOSITORY } });

// --- a fixture template and app with a local template remote --------------------------------------------------------

export const TEMPLATE_RELEASES: readonly Release[] = [
  { versie: '0.1.0', datum: '2026-11-15', notities: [] },
  { versie: '0.2.0', datum: '2026-11-18', notities: ['OUDE-NOTITIE van 0.2.0.'] },
  { versie: '0.3.0', datum: '2026-11-25', notities: ['Voer NOTITIE-0.3.0 uit.'] },
  { versie: '0.4.0', datum: '2026-12-02', notities: [] },
];

export interface TemplateOpzet {
  /** The releases up to and including this version go into the history (ascending). */
  totEnMet: string;
  /** After this release comes one template commit without a release (`shas.fix`); later releases follow after it. */
  fixNa?: string;
}

function commit(root: string, bericht: string): string {
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', bericht);
  return git(root, 'rev-parse', 'HEAD');
}

/**
 * A template repo with a commit per release (`template-v<versie>` as an annotated tag) and optionally a commit
 * without a release. The changelog on every commit holds the releases up to then. Returns the sha per version (and
 * `fix`).
 */
export function bouwTemplate(root: string, opzet: TemplateOpzet): Record<string, string> {
  git(root, 'init', '-q', '-b', 'main');
  const shas: Record<string, string> = {};
  const tot = TEMPLATE_RELEASES.findIndex(({ versie }) => versie === opzet.totEnMet);
  TEMPLATE_RELEASES.slice(0, tot + 1).forEach((release, index) => {
    const tot_nu = TEMPLATE_RELEASES.slice(0, index + 1).toReversed();
    schrijf(root, {
      [CHANGELOG]: changelogTekst(tot_nu),
      [VERSIE_BESTAND]: versieTekst(release.versie),
      '.claude/gates.json': GATES_TEMPLATE,
    });
    shas[release.versie] = commit(root, `release ${release.versie}`);
    git(root, 'tag', '-a', '-m', `template ${release.versie}`, `template-v${release.versie}`);
    if (release.versie === opzet.fixNa) {
      schrijf(root, { 'fix.txt': 'een fix na de release\n' });
      shas['fix'] = commit(root, 'fix na de release');
    }
  });
  return shas;
}

export interface AppOpzet {
  /** The version the app is on (its worktree and `TEMPLATE_VERSION`). */
  versie: string;
  /** The template commit the app is built on; by default the release of `versie`. */
  basis?: string;
  /** Releases for which `template-v<versie>` exists locally; by default all releases in the template. */
  tags?: readonly string[];
  /** Local `v*` tags of the app on template commits: name to sha. The output may not use them. */
  vTags?: Record<string, string>;
  /** An extra file (path to content) in the commit of the app, for example another gates.json. */
  gates?: string;
}

/**
 * An app: a clone of the template at `basis`, its own commit that removes `onderhoud` from `.claude/gates.json`, the
 * remote `template` (with `refs/remotes/template/main` at the tip of the template) and only the requested local tags.
 * The URL of the remote points to something unreachable, so that every attempt to fetch stands out.
 */
export function bouwApp(opzet: { template: string; shas: Record<string, string>; root: string } & AppOpzet): string {
  const { template, shas, root, versie } = opzet;
  git(path.dirname(root), 'clone', '-q', '--no-tags', template, root);
  git(root, 'remote', 'rename', 'origin', 'template');
  git(root, 'checkout', '-q', '-B', 'main', opzet.basis ?? shas[versie] ?? versie);
  schrijf(root, { '.claude/gates.json': opzet.gates ?? GATES_APP });
  commit(root, 'app: gates');
  const tags = opzet.tags ?? TEMPLATE_RELEASES.map((release) => release.versie).filter((v) => shas[v] !== undefined);
  for (const tag of tags) git(root, 'tag', '-a', '-m', `template ${tag}`, `template-v${tag}`, shas[tag] ?? tag);
  for (const [naam, sha] of Object.entries(opzet.vTags ?? {})) git(root, 'tag', naam, sha);
  git(root, 'remote', 'set-url', 'template', ONREIKBAAR);
  return root;
}
