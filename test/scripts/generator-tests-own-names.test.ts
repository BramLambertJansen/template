// Spec kit-and-app-parts, AC-92: the shipped generator tests run on a copy of the app's own files, so they may not use a
// resource name that an app can have taken.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { assembleApp, removeApps, runAppTests, runInApp, writeInApp } from './helpers/assembled-app.ts';

const REPO = path.join(import.meta.dirname, '../..');
const RESOURCES = ['invoices', 'notes', 'notities', 'work-items', 'mixed-notes', 'admin-notes'];

afterEach(removeApps);

/** The generator builds only with an approved spec of the resource. */
async function addResource(app: string, name: string): Promise<void> {
  writeInApp(app, `docs/specs/${name}.md`, `---\nstatus: approved\nnamespace: ${name}\n---\n\n# ${name}\n`);
  const run = await runInApp(app, ['scripts/kit/new-resource.mjs', name, '--rollen', 'user,admin']);
  expect(run.status, `${name}: ${run.output}`).toBe(0);
}

describe('the generator tests in an app with its own resources', () => {
  test(
    'kit-app-parts/AC-92: they are green after the generator added six resources',
    // More room than one run: the assembly, six generator runs and the tests.
    { timeout: 300_000 },
    async () => {
      if (!inTemplate(REPO)) return;
      const app = assembleApp();
      for (const name of RESOURCES) await addResource(app, name);
      const permissions = readFileSync(path.join(app, 'src/shared/permissions.ts'), 'utf8');
      expect(RESOURCES.filter((name) => !permissions.includes(`'${name}:read'`))).toStrictEqual([]);
      const files = readdirSync(path.join(app, 'test/rails'))
        .filter((file) => /^new-resource.*\.test\.ts$/.test(file))
        .map((file) => `test/rails/${file}`);
      expect(files.length).toBeGreaterThanOrEqual(9);

      const run = await runAppTests(app, files);

      const failed = run.output
        .split('\n')
        .filter((line) => /(?:FAIL|Test Files|Tests\s+\d|did not finish)/.test(line));
      const summary = failed.some((line) => line.includes('FAIL')) ? failed.join('\n') : run.output;
      expect(run.status, summary).toBe(0);
      expect(run.output).toMatch(new RegExp(`Test Files\\s+${String(files.length)} passed`));
    },
  );
});
