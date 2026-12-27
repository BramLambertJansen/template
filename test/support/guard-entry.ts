// The guard of an app through its entry point, on throwaway git repositories (spec starter-guard-commands).
import { execFile, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { z } from 'zod';

import { GIT_ENV } from './git-env.ts';

const GUARD = path.resolve('starter/hooks/guard.mjs');
export type Files = Readonly<Record<string, string>>;

export interface Answer {
  readonly verdict: 'deny' | 'ask' | 'allow';
  readonly reason: string;
}

const ASK = z.object({
  hookSpecificOutput: z.object({ permissionDecision: z.literal('ask'), permissionDecisionReason: z.string() }),
});

/** The temp directory of the hook lies beside every repository, so that `../other` is outside the worktree. */
function hookEnv(): NodeJS.ProcessEnv {
  const kept = Object.entries(process.env).filter(([name]) => name !== 'GH_REPO' && !name.startsWith('GIT_'));
  return { ...Object.fromEntries(kept), ...GIT_ENV, TMPDIR: '/nonexistent-hook-tmp' };
}

/** One run of the hook on a Bash command of a session in `cwd`. */
export function hook(cwd: string, command: string, role?: string): Promise<Answer> {
  const agent = role === undefined ? {} : { agent_type: role };
  const payload = { cwd, tool_name: 'Bash', tool_input: { command }, ...agent };
  return new Promise((resolve, reject) => {
    const child = execFile(process.execPath, [GUARD], { env: hookEnv() }, (error, stdout, stderr) => {
      if (error !== null && error.code === 2) resolve({ verdict: 'deny', reason: stderr });
      else if (error !== null) reject(new Error(`guard: ${error.message}`));
      else if (stdout === '') resolve({ verdict: 'allow', reason: '' });
      else
        resolve({ verdict: 'ask', reason: ASK.parse(JSON.parse(stdout)).hookSpecificOutput.permissionDecisionReason });
    });
    child.stdin?.end(JSON.stringify(payload));
  });
}

export const ALLOW: Answer = { verdict: 'allow', reason: '' };

export function put(root: string, file: string, content: string): void {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), content);
}

export function git(root: string, ...args: string[]): string {
  const run = spawnSync('git', args, { cwd: root, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (run.status !== 0) throw new Error(`git ${args.join(' ')}: ${run.stderr}`);
  return run.stdout.trim();
}

/** `git` with `input` on its standard input. */
export function gitInput(root: string, input: string, ...args: string[]): void {
  const run = spawnSync('git', args, { cwd: root, input, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (run.status !== 0) throw new Error(`git ${args.join(' ')}: ${run.stderr}`);
}

/** Commits everything and notes that commit as `origin/main`. */
export function commitAsOrigin(root: string, message: string): void {
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '--no-verify', '-m', message);
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
}

export function initRepository(root: string, files: Files): void {
  mkdirSync(root, { recursive: true });
  for (const [file, content] of Object.entries(files)) put(root, file, content);
  git(root, 'init', '-q', '-b', 'main');
  commitAsOrigin(root, 'test: base');
}

export interface Sandbox {
  /** A new repository with these files, committed and known as `origin/main`. It is built once and then copied. */
  readonly repository: (files: Files) => string;
  /** A new empty directory. */
  readonly folder: () => string;
  readonly remove: () => void;
}

export function sandbox(): Sandbox {
  const top = realpathSync(mkdtempSync(path.join(tmpdir(), 'guard-commands-')));
  const built = new Map<Files, string>();
  let count = 0;
  const folder = () => {
    const dir = path.join(top, String((count += 1)));
    mkdirSync(dir);
    return dir;
  };
  const repository = (files: Files) => {
    let base = built.get(files);
    if (base === undefined) {
      base = path.join(folder(), 'app');
      initRepository(base, files);
      built.set(files, base);
    }
    const copy = path.join(folder(), 'app');
    cpSync(base, copy, { recursive: true, verbatimSymlinks: true });
    return copy;
  };
  const remove = () => {
    rmSync(top, { recursive: true, force: true });
  };
  return { repository, folder, remove };
}
