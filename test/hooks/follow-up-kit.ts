import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { documentInfo } from '../../rails/hooks/lib/document-state.mjs';

// Shared parts for the acceptance tests of docs/specs/taakmandaat-vervolg.md (mandate-follow-up/AC-1 to AC-25).
// Real temporary Git repositories; GitHub data comes from a `gh` stub (no network), as the spec prescribes.

export const REPOSITORY = 'BramLambertJansen/template';
export const BRANCH = 'feat/example';
export const SOURCE = 'src/core/web/ui/example.tsx';
export const S1 = 'docs/specs/s1.md';
export const S2 = 'docs/specs/s2.md';
export const S3 = 'docs/specs/s3.md';
export const ADR = 'docs/adr/0001-voorbeeld.md';
export const ROADMAP = 'docs/roadmap.md';
export const PR = 130;
export const HEADING = '# Roadmap\n\n## Stuk\n\n';

const GATES = readFileSync('.claude/gates.json', 'utf8');
const directories: string[] = [];

export function cleanUp(): void {
  for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true });
}

export function tempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  directories.push(dir);
  return dir;
}

export function git(root: string, args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', ...args], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
}

export function write(root: string, file: string, text: string): void {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), text);
}

export function read(root: string, file: string): string {
  return readFileSync(path.join(root, file), 'utf8');
}

export function commit(root: string, message = 'test: fixture'): string {
  git(root, ['add', '-A']);
  git(root, ['commit', '-q', '-m', message]);
  return git(root, ['rev-parse', 'HEAD']);
}

export function specBody(name: string, status = 'goedgekeurd'): string {
  return `---\nstatus: ${status}\nnamespace: ${name}\n---\n\n# Spec ${name}\n\n## Hergebruik en UX\n\nExisting kit.\n`;
}

export function roadmapText(lines: string[]): string {
  return `${HEADING}${lines.join('\n')}\n`;
}

export function openItem(spec: string, text = 'Task for'): string {
  return `- [ ] ${text} \`${spec}\``;
}

export function doneItem(spec: string, evidence = ` (#${String(PR)})`, text = 'Task for'): string {
  return `- [x] ${text} \`${spec}\`${evidence}`;
}

/** The default roadmap: items of S1 and S2 (lines 5 and 6), an old checked item and an explanation. */
export function baseRoadmap(): string[] {
  return [openItem(S1), openItem(S2), '- [x] Old work (#5)', '', 'Explanation.'];
}

/** The file `.claude/decisions.json` for the given specs (mandates); `branch` is the branch of the decision. */
function decisions(mandated: string[], branch: string): string {
  return JSON.stringify({
    version: 1,
    requiredChecks: ['gate:fast'],
    decisions: mandated.map((file) => ({
      file,
      digest: documentInfo(file, specBody(path.basename(file, '.md')))?.digest,
      repository: REPOSITORY,
      branch,
      status: 'goedgekeurd',
      paths: [SOURCE],
    })),
  });
}

export interface Options {
  /** Specs that are `goedgekeurd` on main; the rest of this list has a mandate when `mandaat` names them. */
  specs: string[];
  mandate: string[];
  roadmap: string[];
  /** No `.claude/decisions.json` (AC-7). */
  withoutRegister?: boolean;
  /** Branch in the decision; different from `BRANCH` means: no active mandate on this branch. */
  decisionBranch?: string;
}

export interface Fixture {
  root: string;
  base: string;
}

/** main (= origin/main) with specs, roadmap, gates and registry; then the branch `feat/example`. */
export function makeRepo(options: Options): Fixture {
  const root = tempDir('mandate-follow-up-');
  git(root, ['init', '-q', '-b', 'main']);
  git(root, ['remote', 'add', 'origin', `https://github.com/${REPOSITORY}.git`]);
  for (const spec of options.specs) write(root, spec, specBody(path.basename(spec, '.md')));
  write(root, ADR, '# 0001 — Example\n\nStatus: voorgesteld\n');
  write(root, ROADMAP, roadmapText(options.roadmap));
  write(root, SOURCE, 'export const version = 1;\n');
  write(root, 'README.md', 'Example.\n');
  write(root, 'package.json', '{\n  "scripts": { "test:unit": "vitest" }\n}\n');
  write(root, '.claude/gates.json', GATES);
  if (options.withoutRegister !== true)
    write(root, '.claude/decisions.json', decisions(options.mandate, options.decisionBranch ?? BRANCH));
  const base = commit(root, 'baseline');
  git(root, ['update-ref', 'refs/remotes/origin/main', base]);
  git(root, ['switch', '-q', '-c', BRANCH]);
  return { root, base };
}

// CHANGED (spec gebouwd-zonder-nummer, ADR 0095): the helpers for `pnpm docs:status` (`bouw`, `ghStub`,
// `draaiDocsStatus`, `maakSymlink`, `builtLine`, `statusOnly`) are gone with the script and the tests that used them.

// REMOVED (roadmap-removed, ADR 0134): the loader of the roadmap gate (`CHECK_ROADMAP`, `roadmapSleutels`) and, with
// their last callers, `exportVan`, `roep` and `testpaden` are gone.
