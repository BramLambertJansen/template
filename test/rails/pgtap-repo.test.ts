import { appendFileSync, cpSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { pgTapPlanViolations, pgTapRowFileViolations, pgTapVormViolations } from '../../scripts/kit/check-policies.mjs';

// Spec kit-app-parts, PR 2: an app has no ratchet, so the text checks of db/tests run on the repo itself, in the kit and
// in an app.
const REPO = path.join(import.meta.dirname, '../..');
const checks = [pgTapVormViolations, pgTapPlanViolations, pgTapRowFileViolations];
const found = (root: string) => checks.flatMap((check) => check(root)).map(({ key }) => key);

test('kit-app-parts/AC-57: the checks on form, plan and row files give nothing on this repo', () => {
  expect(found(REPO)).toStrictEqual([]);
});

test('kit-app-parts/AC-57: the checks read db/tests/app of this repo', () => {
  expect(readdirSync(path.join(REPO, 'db/tests/app'))).toEqual(
    expect.arrayContaining([
      'functions.psql',
      'purge.psql',
      'security.psql',
      'writability-rows.psql',
      'writability.psql',
    ]),
  );
  const copy = mkdtempSync(path.join(tmpdir(), 'pgtap-repo-'));
  cpSync(path.join(REPO, 'db/tests'), path.join(copy, 'db/tests'), { recursive: true });
  appendFileSync(path.join(copy, 'db/tests/app/functions.psql'), '\nselect 1;\n');
  writeFileSync(path.join(copy, 'db/tests/app/probe.sql'), "select ok(true, 'x');\n");

  expect(found(copy)).toStrictEqual([
    expect.stringContaining('db/tests/app/probe.sql'),
    expect.stringContaining('db/tests/app/functions.psql'),
  ]);
});
