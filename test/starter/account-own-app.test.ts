import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { assembleApp, removeApps, runAppTests, writeInApp, type AppRun } from '../scripts/helpers/assembled-app.ts';
import frozen from './fixtures/account-tests.json' with { type: 'json' };
import { makeOwnApp } from './fixtures/own-app.ts';

// Spec account-module, "Closing (PR 7)": the kit tests of the account module hold in an app that chose its own paths,
// texts, roles, start screens, menu and limit. Those that need a database or a browser are not run here.

// The 49 without those that need a database (`*.int.test.ts`) or a browser (`e2e/`), with the
// registration test and the catalogue links.
const RUNNABLE = [
  ...frozen.tests.filter((file) => !file.startsWith('e2e/') && !file.endsWith('.int.test.ts')),
  'src/web/account-registration.test.tsx',
  // The links of the catalogue to the accounts screen (AC-103).
  'src/web/features/design-system/account-links.test.tsx',
  'src/web/features/design-system/wizard-example-busy.test.tsx',
];
const REPO = path.join(import.meta.dirname, '../..');
const TIMEOUT_MS = 300_000;

// Run inside the changed app: the account web and the error texts it registers are what the screens of the module read.
const PROBE = 'src/web/own-choices.test.tsx';
const PROBE_SOURCE = `import { expect, test } from 'vitest';
import { accountTextSets } from '#core/web/copy/account.ts';
import { coreErrorTextSets } from '#core/web/copy/errors.ts';
import { APP_LANGUAGE } from '#shared/app.ts';
import { errorTexts } from './copy/errors.ts';
import { copy } from './copy/ui.ts';
import { account } from './lib/account.ts';

test('the own texts and role labels are in force', () => {
  const shipped = accountTextSets[APP_LANGUAGE];
  expect(account.texts.login.title).toBe('Eigen ' + shipped.login.title);
  expect(account.texts.accounts.rowActions('Anna')).toBe('Eigen ' + shipped.accounts.rowActions('Anna'));
  expect(errorTexts.LAST_ADMIN).toBe('Eigen ' + coreErrorTextSets[APP_LANGUAGE].LAST_ADMIN);
  expect([copy.home.title, copy.dashboard.title]).toEqual(['Start', 'Overzicht']);
  expect([account.roleLabel('user'), account.roleLabel('planner')]).toEqual(['Medewerker', 'Planner']);
});
`;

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

      writeInApp(app, PROBE, PROBE_SOURCE);
      const probe = await runAppTests(app, [PROBE]);

      expect(probe.status, probe.output).toBe(0);

      const kit: AppRun = await runAppTests(app, RUNNABLE);

      expect(kit.status, kit.output).toBe(0);
      expect(kit.output).toMatch(new RegExp(`Test Files\\s+${String(RUNNABLE.length)} passed`));

      // The same app, its own test of the start screens: green here would mean that the changes reach no test.
      const own = await runAppTests(app, ['src/web/routes.test.tsx']);

      expect(own.status, own.output).not.toBe(0);
      // That test reads its texts from the app, so the paths make it fail: the start of the admin, and
      // the way to the login screen from the files page, which this app does not have.
      expect(own.output).toContain("expected '/beheer/start' to be '/admin'");
      expect(own.output).toContain('Expected: "/inloggen"');
    },
    TIMEOUT_MS,
  );
});
