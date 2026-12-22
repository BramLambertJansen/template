// Real temporary git repositories for the tests of spec github-route: a session root with origin/main as the anchor and a
// github.com remote. Fixture commits never depend on the git configuration of the host.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gitFixtureEnv } from './git-env.ts';

const ENV = gitFixtureEnv('GitHub route test', 'github-route@example.test');
const BASES: string[] = [];

export const REPOSITORY = 'acme/widget';

export function git(cwd: string, args: string[], input?: string): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, ...ENV },
    stdio: ['pipe', 'pipe', 'ignore'],
    ...(input === undefined ? {} : { input }),
  }).trim();
}

export function write(root: string, file: string, text: string | Uint8Array): void {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), text);
}

export function commit(root: string, files: readonly string[], message = 'test: change'): string {
  git(root, ['add', '-f', '--', ...files]);
  git(root, ['commit', '-q', '--no-verify', '-m', message]);
  return git(root, ['rev-parse', 'HEAD']);
}

export function removeFixtures(): void {
  for (const base of BASES.splice(0)) rmSync(base, { recursive: true, force: true });
}

/** A temporary directory that `removeFixtures` removes, as a real path. */
export function tempDir(): string {
  const base = realpathSync(mkdtempSync(path.join(tmpdir(), 'gh-route-')));
  BASES.push(base);
  return base;
}

const FILES: Readonly<Record<string, string>> = {
  'package.json': '{"scripts":{"pr:create":"node scripts/kit/pr-create.mjs"}}\n',
  'mise.toml': '[tools]\nnode = "26"\n',
  '.gitignore': 'node_modules/\n*.local.mjs\nignored.txt\n.claude/worktrees/\n',
  'README.md': 'fixture\n',
  'scripts/kit/github-rest.mjs': '// fixture; never run\n',
  'scripts/kit/pr-create.mjs': '// fixture; never run\n',
  'scripts/kit/pr-log.mjs': '// fixture; never run\n',
  'rails/hooks/lib/x.mjs': '// fixture\n',
};

/**
 * `base/main` is the session root on branch `feat/x`; its single commit is `origin/main`, the anchor. `.claude/gates.json`
 * is the one of this repository with `REPOSITORY` as its own name (the tests run from the repository root).
 */
export function repository() {
  const base = tempDir();
  const root = path.join(base, 'main');
  mkdirSync(root);
  git(root, ['init', '-q', '-b', 'main']);
  // An app copy has no `onderhoud` key (app:init removes it), so the fixture sets its own.
  const gates = readFileSync('.claude/gates.json', 'utf8').replace(/^ *"(?:onderhoud|maintenance)": .*\n/m, '');
  write(root, '.claude/gates.json', gates.replace(/^\{/, `{ "onderhoud": { "repository": "${REPOSITORY}" },`));
  for (const [file, text] of Object.entries(FILES)) write(root, file, text);
  const sha = commit(root, ['.'], 'test: fixture');
  git(root, ['update-ref', 'refs/remotes/origin/main', sha]);
  git(root, ['config', 'remote.origin.url', `https://github.com/${REPOSITORY}.git`]);
  git(root, ['switch', '-q', '-c', 'feat/x']);
  return { base, root, sha };
}

export function worktree(repo: { base: string; root: string }, name: string, dir = path.join(repo.base, name)) {
  git(repo.root, ['worktree', 'add', '-q', '-b', `feat/${name}`, dir, 'origin/main']);
  return dir;
}
