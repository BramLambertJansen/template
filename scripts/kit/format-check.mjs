// `pnpm format:check` (framework §4, gate register scripts/kit/gates.mjs): Prettier `--check` on every tracked file and on
// every untracked, not ignored regular file it can read. A cloud sandbox lays overlays into the worktree root (`.bashrc`,
// `.mcp.json`, `.claude/commands`, …) that git lists as untracked but that are mount points or denied to read; Prettier then
// fails on "No files matching the pattern" and no push passes (lesson #1219). Such an untracked path is skipped and named on
// stderr. A tracked path is always checked, readable or not, so a tracked file the sandbox hides stays red
// (docs/operations/agent-doorloop.md).
// Tested in test/scripts/format-check.test.ts (selection) and test/scripts/format-check-cli.test.ts (CLI).
import { spawnSync } from 'node:child_process';
import { accessSync, constants, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CHUNK = 500;

/**
 * The files Prettier checks and the untracked paths it skips, each in input order and once; a path in both lists is tracked.
 * @param {{ tracked: readonly string[], untracked: readonly string[], readable: (file: string) => boolean }} input
 * @returns {{ files: string[], skipped: string[] }}
 */
export function formatTargets({ tracked, untracked, readable }) {
  const seen = new Set(tracked);
  const files = [...seen];
  /** @type {string[]} */
  const skipped = [];
  for (const file of untracked) {
    if (seen.has(file)) continue;
    seen.add(file);
    if (readable(file)) files.push(file);
    else skipped.push(file);
  }
  return { files, skipped };
}

/** The files in arrays of at most `size`, order kept. @param {readonly string[]} files @param {number} size */
export function chunks(files, size) {
  /** @type {string[][]} */
  const out = [];
  for (let start = 0; start < files.length; start += size) out.push(files.slice(start, start + size));
  return out;
}

/** @param {string} cwd @param {readonly string[]} args */
function lsFiles(cwd, args) {
  const result = spawnSync('git', ['ls-files', '-z', ...args], { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) {
    const detail = [result.error?.message, result.stderr?.trim()].filter(Boolean).join('; ');
    throw new Error(`format:check: git ls-files ${args.join(' ')} failed${detail === '' ? '' : `: ${detail}`}`);
  }
  return result.stdout.split('\0').filter((file) => file !== '');
}

/**
 * A regular file the process may read. A sandbox overlay is listed by git as untracked but is a mount point (a directory)
 * or denied to read. @param {string} cwd
 */
const readableIn = (cwd) => (/** @type {string} */ file) => {
  const full = path.join(cwd, file);
  try {
    accessSync(full, constants.R_OK);
    return statSync(full).isFile();
  } catch {
    return false;
  }
};

/** @param {string} cwd @returns {number} the exit code */
function main(cwd) {
  const { files, skipped } = formatTargets({
    tracked: lsFiles(cwd, ['--cached']),
    untracked: lsFiles(cwd, ['--others', '--exclude-standard']),
    readable: readableIn(cwd),
  });
  if (skipped.length > 0)
    console.error(
      `format:check: skipped ${String(skipped.length)} unreadable untracked path(s): ${skipped.join(', ')}`,
    );
  const prettier = createRequire(import.meta.url).resolve('prettier/bin/prettier.cjs');
  let code = 0;
  for (const part of chunks(files, CHUNK)) {
    const result = spawnSync(process.execPath, [prettier, '--ignore-unknown', '--check', '--', ...part], {
      cwd,
      stdio: 'inherit',
    });
    if (result.status !== 0) code = 1;
  }
  return code;
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.cwd());
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
