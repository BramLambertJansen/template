import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { assembleApp, removeApps, runAppTests, type AppRun } from '../scripts/helpers/assembled-app.ts';
import frozen from './fixtures/account-tests.json' with { type: 'json' };
import { makeOwnApp } from './fixtures/own-app.ts';

// Spec account-module, "Closing (PR 7)": the kit tests of the account module hold in an app that chose its own paths,
// texts, roles, start screens, menu and limit. Those that need a database or a browser are not run here.

// The 48 without those that need a database (`*.int.test.ts`) or a browser (`e2e/`), with the registration test.
const RUNNABLE = [
  ...frozen.tests.filter((file) => !file.startsWith('e2e/') && !file.endsWith('.int.test.ts')),
  'src/web/account-registration.test.tsx',
];
const REPO = path.join(import.meta.dirname, '../..');
const TIMEOUT_MS = 300_000;

describe('the tests of the account module in an assembled app with own choices', () => {
  let app = '';

  beforeAll(async () => {
    if (!inTemplate(REPO)) return;
    app = assembleApp();
    await makeOwnApp(app);
  }, TIMEOUT_MS);

  afterAll(removeApps);

  test(
    'account-module/AC-99: they pass, and the routes test of the app fails on the changes',
    async () => {
      if (!inTemplate(REPO)) return;

      const kit: AppRun = await runAppTests(app, RUNNABLE);

      expect(kit.status, kit.output).toBe(0);
      expect(kit.output).toMatch(new RegExp(`Test Files\\s+${String(RUNNABLE.length)} passed`));

      // The same app, its own test of the start screens: green here would mean that the changes reach no test.
      const own = await runAppTests(app, ['src/web/routes.test.tsx']);

      expect(own.status, own.output).not.toBe(0);
      // Both start screens have another heading, so their cases are among the failures.
      expect(own.output).toContain("expected 'Start' to be 'Home'");
      expect(own.output).toContain("expected 'Overzicht' to be 'Dashboard'");
    },
    TIMEOUT_MS,
  );
});
