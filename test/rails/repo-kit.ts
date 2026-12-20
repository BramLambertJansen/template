// Shared helpers for tests that build a temporary git repo with an origin/main merge-base and run the ratchet in it; not a
// test itself. Renamed from schaduw-kit.ts by spec schaduwmodus-weg: the shadow register helpers are gone, the repo helpers stay.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect } from 'vitest';

export const ROOT = path.resolve(import.meta.dirname, '../..');
export const RATCHET = path.join(ROOT, 'scripts/kit/ratchet.mjs');
export const SPEC = 'docs/template/specs/x.md';

export interface Violation {
  key: string;
  message: string;
}
/** Key and message together, for toContain assertions that do not pin what is key and what is message. */
export function tekst(violations: readonly Violation[]): string {
  return violations.map((violation) => `${violation.key}\n${violation.message}`).join('\n');
}

// --- temporary git repos -------------------------------------------------------------------------------------------------

const dirs: string[] = [];
/** For `afterEach`. */
export function ruimOp(): void {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
}

// The real path table of the template: check-docs in the temporary repo demands the floor, approvers and CODEOWNERS.
// `onderhoud` always added: after `app:init` (check:new-resource) it is missing from the real path table.
const GATES_ECHT: unknown = JSON.parse(readFileSync(path.join(ROOT, '.claude/gates.json'), 'utf8'));
export const GATES_TEMPLATE = JSON.stringify({
  onderhoud: { repository: 'BramLambertJansen/template' },
  ...(typeof GATES_ECHT === 'object' && GATES_ECHT !== null ? GATES_ECHT : {}),
});
export const GATES_APP = JSON.stringify({ paden: {}, template: { repository: 'acme/sjabloon' } });

export function git(cwd: string, datum: string | undefined, ...args: string[]): void {
  const env = { ...process.env, ...(datum === undefined ? {} : { GIT_COMMITTER_DATE: datum, GIT_AUTHOR_DATE: datum }) };
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8', env });
  expect(r.status, r.stderr).toBe(0);
}

export interface Opzet {
  /** The content of .claude/gates.json; by default a template (with `onderhoud`). */
  gates?: string;
  /** The committer date of HEAD (ISO with time zone). */
  datum?: string;
  /** No origin/main ref: then there is no merge base. */
  zonderOrigin?: boolean;
  /** Extra files (path to content) and empty directories in the temporary repo. */
  extraBestanden?: Record<string, string>;
  extraMappen?: string[];
}

/**
 * A git repo with a base commit (origin/main) and then an empty commit with the given committer date.
 */
export function maakRepo(opzet: Opzet = {}): string {
  const { gates = GATES_TEMPLATE, datum = '2026-11-05T12:00:00Z', zonderOrigin = false } = opzet;
  const dir = mkdtempSync(path.join(tmpdir(), 'repo-kit-'));
  dirs.push(dir);
  const bestanden: Record<string, string> = {
    'package.json': JSON.stringify({ scripts: {} }),
    'src/leeg.ts': 'export {};\n',
    '.kit/baseline.json': '{}\n',
    // GEWIJZIGD (english-conversion-tools/AC-1): a template repo carries the rename map, or the strict channel is red.
    '.kit/rename-map.json': readFileSync(path.join(ROOT, '.kit/rename-map.json'), 'utf8'),
    // GEWIJZIGD (english-conversion-tools/AC-16): a template repo carries a minimal glossary, or the strict `glossary` channel is red.
    // GEWIJZIGD (english-conversion-expand/AC-2): the strict bilingual-table channel needs the glossary rows of the word table, so the fixture carries the real glossary.
    'docs/glossary.md': readFileSync(path.join(ROOT, 'docs/glossary.md'), 'utf8'),
    // The real glossary links to this ADR; check-docs reports a link that points to nothing.
    'docs/template/adr/0116-english-as-repository-language.md': '# 0116 — Stub\n\nStatus: geaccepteerd\n',
    // GEWIJZIGD (english-conversion-tools/AC-15): a template repo carries `.git-blame-ignore-revs`, or the strict channel is red.
    '.git-blame-ignore-revs': '# Commits that `git blame` skips (header comment only; no SHAs in the fixture).\n',
    // GEWIJZIGD (english-conversion-tools/AC-18): a template repo carries the parser keyword file, or the strict channel is red.
    '.kit/parser-keywords.json': '{"version":1,"entries":[]}\n',
    '.claude/gates.json': gates,
    '.github/CODEOWNERS': readFileSync(path.join(ROOT, '.github/CODEOWNERS'), 'utf8'),
    [SPEC]: '---\nstatus: voorstel\nnamespace: x\n---\n\n# X\n',
  };
  Object.assign(bestanden, opzet.extraBestanden ?? {});
  for (const map of opzet.extraMappen ?? []) mkdirSync(path.join(dir, map), { recursive: true });
  for (const [pad, inhoud] of Object.entries(bestanden)) {
    mkdirSync(path.dirname(path.join(dir, pad)), { recursive: true });
    writeFileSync(path.join(dir, pad), inhoud);
  }
  git(dir, undefined, 'init', '-q');
  git(dir, '2026-10-01T12:00:00Z', 'add', '-A');
  git(dir, '2026-10-01T12:00:00Z', 'commit', '-qm', 'base');
  if (!zonderOrigin) git(dir, undefined, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(dir, datum, 'add', '-A');
  git(dir, datum, 'commit', '-q', '--allow-empty', '-m', 'head');
  return dir;
}

/** The ratchet as a process with `dir` as working directory. */
export function ratchet(dir: string, ...args: string[]) {
  return spawnSync(process.execPath, [RATCHET, ...args], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 60_000,
    env: { ...process.env, GITHUB_ACTIONS: '' },
  });
}
