import { defineConfig, devices } from '@playwright/test';
import { availableParallelism } from 'node:os';
import { weinigGeheugen } from './scripts/kit/geheugen.mjs';

// E2E always runs against the real local stack, never with a mocked API. Locally the owner starts it with
// `pnpm dev`; in the runner of `pnpm ui:check` (ADR 0044) Playwright starts the API and Vite itself.
const webPort = process.env['WEB_PORT'] ?? '5173';
// The same origin as APP_ORIGIN: otherwise the CSRF check and Better Auth refuse every POST (localhost ≠ 127.0.0.1).
const baseURL = process.env['APP_ORIGIN'] ?? `http://localhost:${webPort}`;
const inRunner = process.env['RUNNER'] === '1';
const outputDir = process.env['RUNNER_OUTPUT_DIR'];
// A shard of the e2e suite in CI (ADR 0076 point 4): `UI_DEEL=1/2` or `2/2`; empty or absent runs everything.
const uiDeel = process.env['UI_DEEL'] ?? '';
const shard = /^([12])\/2$/.exec(uiDeel)?.[1];
if (uiDeel !== '' && shard === undefined) throw new Error(`UI_DEEL moet 1/2 of 2/2 zijn, niet ${uiDeel}`);

export default defineConfig({
  testDir: 'e2e',
  // The prod smoke runs only against the image (playwright.smoke.config.ts, scripts/check-image.sh).
  testIgnore: '**/*.smoke.spec.ts',
  forbidOnly: true,
  // Half of the cores, at most 4: every worker runs its own Chromium next to the API and Vite.
  workers: weinigGeheugen() ? 1 : Math.min(4, Math.max(1, Math.floor(availableParallelism() / 2))),
  // Transitions shortened (styles/index.css): otherwise axe measures colors halfway through transition-colors (flaky contrast).
  // In the runner, on a red test, a trace (DOM, network, console per step) and a screenshot in outputDir; CI uploads them
  // as runner-output-<n>. So an unstable test can be explained after one red run, without repeating it locally. Without
  // screencast in the trace: that is the most expensive part of the recording, which runs along with every test. No
  // retries: they hide instability.
  use: {
    baseURL,
    reducedMotion: 'reduce',
    ...(inRunner ? { trace: { mode: 'retain-on-failure', screenshots: false }, screenshot: 'only-on-failure' } : {}),
  },
  projects: [{ name: 'chromium', use: devices['Desktop Chrome'] }],
  ...(outputDir === undefined ? {} : { outputDir: `${outputDir}/test-results` }),
  ...(shard === undefined ? {} : { shard: { current: Number(shard), total: 2 } }),
  ...(inRunner
    ? {
        webServer: [
          { command: 'node src/api/server.ts', url: 'http://127.0.0.1:8787/api/health' },
          // Without TurboFan fast API calls: V8 in the runner image aborted the dev server ("Lazy deopt after a fast API
          // call with return value is unsupported", in Buffer.byteLength on a 5.6 MB module), and every later test failed
          // with ERR_CONNECTION_REFUSED (lesson #1119).
          {
            command: 'node --no-turbo-fast-api-calls node_modules/vite/bin/vite.js --configLoader native',
            url: baseURL,
          },
        ],
      }
    : {}),
});
