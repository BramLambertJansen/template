import { availableParallelism } from 'node:os';
import { defineConfig } from 'vitest/config';
import { catalogusIndex } from './scripts/kit/catalogus-index.ts';
import { krapEnBelast, vitestWorkers, weinigGeheugen } from './scripts/kit/geheugen.mjs';

// unit en web draaien in de sandbox; int alleen via `pnpm test:db` in de runner (framework §4, Tests; ADR 0044).
// In de runner is de repo read-only: de cache gaat dan naar RUNNER_CACHE_DIR.
const runnerCache = process.env['RUNNER_CACHE_DIR'];
// Repo-variabelen van een git-hook weg vóór elke test (test/setup/git-env.ts).
const gitEnv = './test/setup/git-env.ts';
// Eén tijdelijke hoofdmap per testrun, na afloop weg (test/setup/tmp-root.ts, leerpunt #396).
const tmpRoot = './test/setup/tmp-root.ts';
// De proef van de kooi, één keer per run voor unit en web; int draait in de runner en doet niet mee (ADR 0088).
const vermogen = './test/setup/vermogen.ts';
// Telt overgeslagen tests in unit en web: lokaal één waarschuwing, in CI rood (ADR 0088).
const skipReporter = './test/setup/skip-reporter.ts';

export default defineConfig({
  plugins: [catalogusIndex(import.meta.dirname)],
  ...(runnerCache === undefined ? {} : { cacheDir: runnerCache }),
  // De toolchain van de branch-pin (spec pin-toolchain) valt buiten elke include; de watcher volgt zijn duizenden bestanden niet.
  server: { watch: { ignored: ['**/.toolchain/**'] } },
  test: {
    // Begrens de gezamenlijke unit-/DOM-belasting, ook op hosts met veel CPU's; bij weinig geheugen of hoge CPU-last hooguit
    // twee (#866), bij beide samen één (#1000).
    maxWorkers: vitestWorkers({
      beperkt: weinigGeheugen(),
      cpus: availableParallelism(),
      krapEnBelast: krapEnBelast(),
    }),
    // Eén keer per run, voor alle projecten samen: test/setup/tmp-root.ts.
    globalSetup: [tmpRoot],
    reporters: ['default', skipReporter],
    projects: [
      {
        test: {
          name: 'unit',
          // De rails-tests starten ESLint en de bundeltest bouwt met Vite; samen halen ze 5 s niet altijd.
          testTimeout: 15_000,
          include: ['{src,test}/**/*.test.ts'],
          exclude: ['**/*.int.test.ts', 'test/rails/fixtures/**'],
          environment: 'node',
          // Unitbestanden hebben eigen fixtures; de gedeelde database hoort bij het seriële int-project.
          fileParallelism: true,
          setupFiles: [gitEnv],
          globalSetup: [vermogen],
        },
      },
      {
        // Componenten en routes in een DOM (jsdom); draait net als unit in de sandbox.
        test: {
          name: 'web',
          include: ['src/**/*.test.tsx'],
          environment: 'jsdom',
          globalSetup: [vermogen],
        },
      },
      {
        test: {
          name: 'int',
          include: ['{src,test}/**/*.int.test.ts'],
          exclude: ['test/rails/fixtures/**'],
          environment: 'node',
          // Eén database voor alle bestanden: parallel zien racetests de commits van andere bestanden (roles.int.test.ts).
          fileParallelism: false,
          setupFiles: [gitEnv],
        },
      },
    ],
  },
});
