import { defineConfig, devices } from '@playwright/test';

// Browser smoke against the running production image (ADR 0049), only via scripts/check-image.sh with SMOKE_BROWSER=1.
// No webServer: the script starts the container and passes the URL. The regular e2e (playwright.config.ts) skips these
// specs; this config picks up only *.smoke.spec.ts.
const baseURL = process.env['SMOKE_BASE_URL'];
if (baseURL === undefined || baseURL === '') {
  throw new Error('SMOKE_BASE_URL ontbreekt: draai de smoke via SMOKE_BROWSER=1 scripts/check-image.sh <image>.');
}

export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.smoke.spec.ts',
  forbidOnly: true,
  retries: 0,
  workers: 1,
  // The repo is mounted read-only in the container; output goes to a writable place.
  outputDir: process.env['SMOKE_OUTPUT_DIR'] ?? 'test-results/smoke',
  use: { baseURL },
  projects: [{ name: 'chromium', use: devices['Desktop Chrome'] }],
});
