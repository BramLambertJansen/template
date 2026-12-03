import { defineConfig, devices } from '@playwright/test';
import { readdirSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import { weinigGeheugen } from './scripts/kit/geheugen.mjs';

// E2E draait altijd tegen de echte lokale stack, nooit met een gemockte API. Lokaal start de eigenaar die met
// `pnpm dev`; in de runner van `pnpm ui:check` (ADR 0044) start Playwright de API en Vite zelf.
const webPort = process.env['WEB_PORT'] ?? '5173';
// Dezelfde origin als APP_ORIGIN: anders weigeren de CSRF-controle en Better Auth elke POST (localhost ≠ 127.0.0.1).
const baseURL = process.env['APP_ORIGIN'] ?? `http://localhost:${webPort}`;
const inRunner = process.env['RUNNER'] === '1';
const outputDir = process.env['RUNNER_OUTPUT_DIR'];
// One part of the e2e suite in CI (ADR 0076 point 4): `UI_DEEL=1/3`, `2/3` or `3/3`; empty or absent runs everything.
const uiDeel = process.env['UI_DEEL'] ?? '';
const shard = /^([123])\/3$/.exec(uiDeel)?.[1];
if (uiDeel !== '' && shard === undefined) throw new Error(`UI_DEEL must be 1/3, 2/3 or 3/3, got ${uiDeel}`);
// A part takes every third spec file in sorted order (file n goes to part n mod 3), not Playwright's `shard`: that one
// gives part 1 the first third of the tests, and the slow files sort first. test/rails/ci-in-delen.test.ts (AC-7) proves
// that the parts together are exactly the full list.
const partFiles = (part: number) =>
  readdirSync(path.join(import.meta.dirname, 'e2e'), { recursive: true, encoding: 'utf8' })
    .map((file) => file.split(path.sep).join('/'))
    .filter((file) => file.endsWith('.spec.ts') && !file.endsWith('.smoke.spec.ts'))
    .toSorted()
    .filter((_, index) => index % 3 === part - 1)
    .map((file) => `**/e2e/${file}`);

export default defineConfig({
  testDir: 'e2e',
  // De prod-smoke draait alleen tegen de image (playwright.smoke.config.ts, scripts/check-image.sh).
  testIgnore: '**/*.smoke.spec.ts',
  forbidOnly: true,
  // De helft van de cores, hooguit 4: elke worker draait een eigen Chromium naast de API en Vite.
  workers: weinigGeheugen() ? 1 : Math.min(4, Math.max(1, Math.floor(availableParallelism() / 2))),
  // Overgangen ingekort (styles/index.css): axe meet anders kleuren halverwege transition-colors (flaky contrast).
  // In de runner bij een rode test een trace (DOM, netwerk, console per stap) en een screenshot in outputDir; CI uploadt die
  // als runner-output-<n>. Zo is een instabiele test na één keer rood te verklaren, zonder hem lokaal te herhalen. Zonder
  // screencast in de trace: dat is het duurste deel van de opname, die bij elke test meeloopt. Geen retries: die verbergen
  // instabiliteit.
  use: {
    baseURL,
    reducedMotion: 'reduce',
    ...(inRunner ? { trace: { mode: 'retain-on-failure', screenshots: false }, screenshot: 'only-on-failure' } : {}),
  },
  projects: [{ name: 'chromium', use: devices['Desktop Chrome'] }],
  // In the runner, list the duration of every test file (max 0 = all, threshold 0 ms), so the CI log shows how the time
  // spreads over the ui:check parts (ADR 0076 point 4).
  ...(inRunner ? { reportSlowTests: { max: 0, threshold: 0 } } : {}),
  ...(outputDir === undefined ? {} : { outputDir: `${outputDir}/test-results` }),
  ...(shard === undefined ? {} : { testMatch: partFiles(Number(shard)) }),
  ...(inRunner
    ? {
        webServer: [
          { command: 'node src/api/server.ts', url: 'http://127.0.0.1:8787/api/health' },
          { command: 'node node_modules/vite/bin/vite.js --configLoader native', url: baseURL },
        ],
      }
    : {}),
});
