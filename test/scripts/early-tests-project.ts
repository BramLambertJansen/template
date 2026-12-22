import { spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  closeSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Temporary Vitest projects for test/scripts/early-tests*.test.ts (not a test itself). Everything a case writes stays in
// its own temporary directory; node_modules is a link to the repo's, so the cache dirs are set inside the project.
export const ROOT = path.join(import.meta.dirname, '../..');
export const CLI = path.join(ROOT, 'scripts/kit/early-tests.mjs');
const dirs: string[] = [];

export const HEAD = "import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';\n";
export const WAIT_FILE = `${HEAD}
test('status waits', () => expect(501, 'NOT_IMPLEMENTED').toBe(200));
test('thrown waits', () => { throw new Error('got 501 NOT_IMPLEMENTED'); });
`;

const CONFIG = `
const cacheDir = '.cache';
const exclude = ['**/*.int.test.ts', 'test/rails/fixtures/**'];
export default {
  cacheDir,
  test: {
    projects: [
      { cacheDir, test: { name: 'unit', include: ['{src,test}/**/*.test.ts'], exclude, setupFiles: ['./test/setup/env.ts'] } },
      { cacheDir, test: { name: 'web', include: ['src/**/*.test.tsx'] } },
      { cacheDir, test: { name: 'int', include: ['{src,test}/**/*.int.test.ts'], exclude: ['test/rails/fixtures/**'] } },
    ],
  },
};
`;

export function write(dir: string, files: Readonly<Record<string, string>>): void {
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), content);
  }
}

export function project(files: Readonly<Record<string, string>> = {}): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'early-tests-')));
  dirs.push(dir);
  symlinkSync(path.join(ROOT, 'node_modules'), path.join(dir, 'node_modules'));
  write(dir, {
    'package.json': '{ "private": true, "type": "module" }\n',
    'vitest.config.ts': CONFIG,
    'test/setup/env.ts': 'export {};\n',
    '.gitignore': 'node_modules\n.cache\nran-*\nrunner.log\n',
    ...files,
  });
  return dir;
}

export function removeProjects(): void {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
}

/** A test file that leaves the marker `ran-<name>` in the project, its working directory, when it runs. */
export function marking(name: string): string {
  return [
    "import { writeFileSync } from 'node:fs';",
    "import { test } from 'vitest';",
    `test('${name} runs', () => writeFileSync('ran-${name}', ''));`,
    '',
  ].join('\n');
}

export const ran = (dir: string, name: string): boolean => existsSync(path.join(dir, `ran-${name}`));

function env(dir: string, extra: Readonly<Record<string, string>>): Record<string, string> {
  return {
    PATH: process.env['PATH'] ?? '/usr/bin:/bin',
    HOME: dir,
    TMPDIR: tmpdir(),
    NO_COLOR: '1',
    GIT_CONFIG_NOSYSTEM: '1',
    ...extra,
  };
}

function git(dir: string, ...args: string[]): void {
  const identity = ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', '-c', 'commit.gpgsign=false'];
  const r = spawnSync('git', [...identity, ...args], { cwd: dir, encoding: 'utf8', env: env(dir, {}) });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
}

export function commitAll(dir: string): void {
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '--no-verify', '-m', 'change');
}

/** A repository with `origin/main` at the current files and a feature branch checked out. */
export function withBase(dir: string): string {
  git(dir, 'init', '-q', '-b', 'main');
  commitAll(dir);
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(dir, 'checkout', '-q', '-b', 'feat/x');
  return dir;
}

export interface Result {
  readonly code: number | null;
  readonly output: string;
  /** The final block: from the first line of early-tests itself. */
  readonly block: string;
}

interface Call {
  readonly env?: Readonly<Record<string, string>>;
  readonly cli?: string;
}

export function cli(dir: string, part: string, call: Call = {}): Promise<Result> {
  // One file for both streams, as a CI log has: two pipes arrive in any order.
  const logDir = mkdtempSync(path.join(tmpdir(), 'early-tests-log-'));
  dirs.push(logDir);
  const log = path.join(logDir, 'output.log');
  const fd = openSync(log, 'a');
  const child = spawn(process.execPath, [call.cli ?? CLI, part], {
    cwd: dir,
    env: env(dir, call.env ?? {}),
    stdio: ['ignore', fd, fd],
  });
  closeSync(fd);
  return new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code) => {
      const output = readFileSync(log, 'utf8');
      const start = output.search(/^[✓✗…] early-tests:/m);
      resolve({ code, output, block: start === -1 ? '' : output.slice(start) });
    });
  });
}

/**
 * A copy of the scripts in the project, with a stub as runner.sh: whether the CLI finds the runner next to itself or in
 * the working directory, it reaches the stub and never the real stack.
 */
export function withStubRunner(dir: string, exit = 0): { dir: string; cli: string; calls: () => string[] } {
  for (const part of ['scripts', 'rails/hooks/lib']) {
    cpSync(path.join(ROOT, part), path.join(dir, part), { recursive: true });
  }
  const log = path.join(dir, 'runner.log');
  const runner = path.join(dir, 'scripts/runner.sh');
  writeFileSync(
    runner,
    `#!/usr/bin/env bash\necho "$1|$EARLY_TESTS" | tr '\\n' ' ' >> '${log}'\nexit ${String(exit)}\n`,
  );
  chmodSync(runner, 0o755);
  return {
    dir,
    cli: path.join(dir, 'scripts/kit/early-tests.mjs'),
    calls: () => (existsSync(log) ? [readFileSync(log, 'utf8').trim()] : []),
  };
}
