import { availableParallelism } from 'node:os';
import { defineConfig } from 'vitest/config';
import { catalogueIndex } from './scripts/kit/catalogus-index.ts';
import { tightAndLoaded, vitestWorkers, littleMemory } from './scripts/kit/geheugen.mjs';

// unit and web run in the sandbox; int only via `pnpm test:db` in the runner (framework §4, Tests; ADR 0044).
// In the runner the repo is read-only: the cache then goes to RUNNER_CACHE_DIR.
const runnerCache = process.env['RUNNER_CACHE_DIR'];
// Repo variables of a git hook removed before every test (test/setup/git-env.ts).
const gitEnv = './test/setup/git-env.ts';
// One temporary root directory per test run, removed afterwards (test/setup/tmp-root.ts, lesson #396).
const tmpRoot = './test/setup/tmp-root.ts';
// The trial of the cage, once per run for unit and web; int runs in the runner and does not take part (ADR 0088).
const capability = './test/setup/capability.ts';
// Counts skipped tests in unit and web: locally one warning, in CI red (ADR 0088).
const skipReporter = './test/setup/skip-reporter.ts';

export default defineConfig({
  plugins: [catalogueIndex(import.meta.dirname)],
  ...(runnerCache === undefined ? {} : { cacheDir: runnerCache }),
  test: {
    // Bound the combined unit/DOM load, also on hosts with many CPUs; with little memory or high CPU load at most
    // two (#866), with both together one (#1000).
    maxWorkers: vitestWorkers({
      limited: littleMemory(),
      cpus: availableParallelism(),
      tightAndLoaded: tightAndLoaded(),
    }),
    // Once per run, for all projects together: test/setup/tmp-root.ts.
    globalSetup: [tmpRoot],
    reporters: ['default', skipReporter],
    projects: [
      {
        test: {
          name: 'unit',
          // The rails tests start ESLint and the bundle test builds with Vite; together they do not always make 5 s.
          testTimeout: 15_000,
          include: ['{src,test}/**/*.test.ts'],
          exclude: ['**/*.int.test.ts', 'test/rails/fixtures/**'],
          environment: 'node',
          // Unit files have their own fixtures; the shared database belongs to the serial int project.
          fileParallelism: true,
          setupFiles: [gitEnv],
          globalSetup: [capability],
        },
      },
      {
        // Components and routes in a DOM (jsdom); runs in the sandbox just like unit.
        test: {
          name: 'web',
          include: ['src/**/*.test.tsx'],
          environment: 'jsdom',
          globalSetup: [capability],
        },
      },
      {
        test: {
          name: 'int',
          include: ['{src,test}/**/*.int.test.ts'],
          exclude: ['test/rails/fixtures/**'],
          environment: 'node',
          // One database for all files: in parallel, race tests see the commits of other files (roles.int.test.ts).
          fileParallelism: false,
          setupFiles: [gitEnv],
        },
      },
    ],
  },
});
