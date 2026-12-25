// An assembled starter for tests that run the kit's own tests in an app (spec kit-and-app-parts, "PR 4: kit tests per
// file"). `node_modules` is a link to that of the repo, so never run pnpm there: it could empty the real one.
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { assemble } from '../../../scripts/kit/starter-assemble.mjs';

const REPO = path.join(import.meta.dirname, '../../..');
// Per run. Below the 120 s of a test with one run, so a hanging run is reported with its output; a test that does more
// work gives itself more room.
const RUN_TIMEOUT_MS = 110_000;
const apps: string[] = [];

export interface AppRun {
  readonly status: number;
  readonly output: string;
}

/** A fresh assembled starter in a temporary directory, with the packages of the repo linked in. */
export function assembleApp(): string {
  const app = realpathSync(mkdtempSync(path.join(tmpdir(), 'assembled-app-')));
  apps.push(app);
  assemble(app, { repo: REPO, trial: true });
  symlinkSync(path.join(REPO, 'node_modules'), path.join(app, 'node_modules'));
  return app;
}

/** Refuses a path outside the app, or through the link to the packages of the repo. */
export function writeInApp(app: string, file: string, content: string): void {
  const target = path.resolve(app, file);
  const segments = path.relative(app, target).split(path.sep);
  if (segments[0] === '' || segments[0] === '..' || segments.includes('node_modules'))
    throw new Error(`writeInApp: ${file} is not a file of the app`);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
}

/** The link goes first, so that removing the directory can never reach the packages of the repo. */
export function removeApps(): void {
  for (const app of apps.splice(0)) {
    // Without `recursive` this removes a link, and does nothing when the assembly failed before there was one.
    rmSync(path.join(app, 'node_modules'), { force: true });
    rmSync(app, { recursive: true, force: true });
  }
}

function appEnv(app: string): NodeJS.ProcessEnv {
  const inherited = Object.entries(process.env).filter(
    ([name]) => !name.startsWith('VITEST') && name !== 'FORCE_COLOR',
  );
  return { ...Object.fromEntries(inherited), NO_COLOR: '1', RUNNER_CACHE_DIR: path.join(app, '.runner-cache') };
}

/** `node <args>` in the app; a failing command gives its status and output, it does not throw. */
export function runInApp(app: string, args: readonly string[]): Promise<AppRun> {
  const options = { cwd: app, env: appEnv(app), timeout: RUN_TIMEOUT_MS, maxBuffer: 32 * 1024 * 1024 };
  return new Promise((resolve) => {
    execFile(process.execPath, [...args], options, (error, stdout, stderr) => {
      const output = `${stdout}${stderr}`;
      if (error === null) resolve({ status: 0, output });
      else if (error.killed !== true && typeof error.code === 'number') resolve({ status: error.code, output });
      // A timeout, a signal, too much output or a failed start: without this the output just stops.
      else {
        const why = `signal ${String(error.signal)}, limit ${String(RUN_TIMEOUT_MS)} ms`;
        resolve({ status: 1, output: `${output}\nthe run did not finish (${why}): ${error.message}` });
      }
    });
  });
}

/**
 * The named test files of the app, run by the app's own vitest.config.ts. The `native` config loader writes no
 * temporary config file, which would go into node_modules through the link.
 */
export function runAppTests(app: string, files: readonly string[]): Promise<AppRun> {
  const vitest = path.join(app, 'node_modules/vitest/vitest.mjs');
  return runInApp(app, [vitest, 'run', '--configLoader', 'native', '--maxWorkers=2', ...files]);
}
