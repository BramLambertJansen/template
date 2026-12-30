import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { newPaths } from '../rails/path-table-kit.ts';
import { GIT_ENV } from '../support/git-env.ts';

export { GIT_ENV };

// Shared fixtures for the script tests of spec app-padtabel (no test itself): a directory with `.claude/gates.json` and an
// app file, a copy of the kit to run `scripts/kit/*.mjs` in that directory, and a gates.json text in the layout of the
// real one (one row per line, so a git merge works row by row).
export const ROOT = path.join(import.meta.dirname, '../..');

export interface Result {
  status: number | null;
  stdout: string;
  stderr: string;
}

/** Runs a command synchronously in `cwd`; the caller judges the result. */
export function run(cwd: string, [command = '', ...args]: string[], env: Record<string, string> = {}): Result {
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, ...GIT_ENV, CLAUDECODE: '', ...env },
    timeout: 60_000,
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

/** Git in `cwd`; throws on an error and returns stdout (without trailing newline). */
export function git(cwd: string, ...args: string[]): string {
  const out = run(cwd, ['git', ...args]);
  if (out.status !== 0) throw new Error(`git ${args.join(' ')}: ${out.stderr}`);
  return out.stdout.trim();
}

export function newDir(prefix: string, dirs: string[]): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

export function write(dir: string, files: Record<string, string>) {
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), content);
  }
}

/** Copies `scripts/kit` and `rails/hooks/lib` to `dir`, so `node scripts/kit/<script>.mjs` runs there with its own imports. */
export function copyKit(dir: string) {
  for (const map of ['scripts/kit', 'rails/hooks/lib']) {
    mkdirSync(path.join(dir, map), { recursive: true });
    cpSync(path.join(ROOT, map), path.join(dir, map), { recursive: true });
  }
}

export const MAINTENANCE_LINE = '  "maintenance": { "repository": "BramLambertJansen/template" },\n';

/**
 * A gates.json in the new form, one row per line; `extraRow` comes after the first row (in the middle of `paden`),
 * `maintenance` and `goedkeurders` are below it, far from the rows.
 */
export function gatesText(extraRow?: string): string {
  const rows = Object.entries(newPaths()).map(([glob, row]) => `    ${JSON.stringify(glob)}: ${JSON.stringify(row)}`);
  const all = extraRow === undefined ? rows : [...rows.slice(0, 1), `    ${extraRow}`, ...rows.slice(1)];
  return [
    '{',
    '  "$comment": "template",',
    '  "paden": {',
    all.join(',\n'),
    '  },',
    MAINTENANCE_LINE.trimEnd(),
    '  "merge": "niet-kritiek",',
    '  "testpaden": ["**/*.test.*", "test/**"],',
    '  "jsonGates": { "package.json": ["scripts"] },',
    '  "gegenereerd": [],',
    '  "migraties": ["db/migrations/**"],',
    '  "mcpLezen": [],',
    '  "goedkeurders": ["bramlambertjansen"],',
    '  "schrijfrecht": {',
    '    "architect": ["docs/specs/**", "docs/adr/**"],',
    '    "tester": ["**/*.test.*", "test/**"],',
    '    "reviewer": [],',
    '    "developer": ["**"]',
    '  }',
    '}',
    '',
  ].join('\n');
}
