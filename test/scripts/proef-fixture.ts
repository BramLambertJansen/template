import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Shared fixtures for the tests of the trial copy (not a test itself); the source repo that assembles is in
// trial-fixture.ts. A working directory has `bron` (the source repo) and `tmp` (an own TMPDIR for the child processes,
// so "the temporary directory no longer exists" can be tested without touching other runs).
// CHANGED (old-app-route-removed, ADR 0133): the source with the app:init input (maakBron, schrijfDriver, the template
// gates) went with the tests that used it.
export const ROOT = path.join(import.meta.dirname, '../..');
export const CHECK = path.join(ROOT, 'scripts/kit/draai-proef.mjs');
export const MODULE = path.join(ROOT, 'scripts/kit/proef-kopie.mjs');

export interface Werkmap {
  base: string;
  bron: string;
  tmp: string;
}

export function git(cwd: string, args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', ...args], {
    cwd,
    encoding: 'utf8',
  }).trim();
}

export function nieuweWerkmap(dirs: string[]): Werkmap {
  const base = mkdtempSync(path.join(tmpdir(), 'trial-test-'));
  dirs.push(base);
  const tmp = path.join(base, 'tmp');
  mkdirSync(tmp);
  return { base, bron: path.join(base, 'bron'), tmp };
}

export interface Uitslag {
  code: number | null;
  stdout: string;
  stderr: string;
  alles: string;
}

/** Runs node synchronously with an own TMPDIR; combines stdout and stderr in `alles`. */
export function draaiNode(args: string[], cwd: string, env: Record<string, string>): Uitslag {
  const result = spawnSync(process.execPath, args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, ...env },
    timeout: 60_000,
  });
  return {
    code: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
    alles: `${result.stdout}\n${result.stderr}`,
  };
}

/** All directories in the TMPDIR of the working directory with this prefix. */
export function overgebleven(werkmap: Werkmap, prefix: string): string[] {
  return readdirSync(werkmap.tmp).filter((naam) => naam.startsWith(prefix));
}

export function bewaardPad(uitvoer: string): string {
  const match = /kopie bewaard in (.+)$/m.exec(uitvoer);
  if (match?.[1] === undefined) throw new Error(`no "kopie bewaard in" in the output:\n${uitvoer}`);
  return match[1].trim();
}
