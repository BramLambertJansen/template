import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { pgTapPlanMeldingen } from '../../scripts/kit/check-policies.mjs';
import { meldingen, strikt } from '../../scripts/kit/ratchet.mjs';

// Lesson #1100: `select plan(n);` that differs from the number of pgTAP assertions only shows in CI (`test:db`). The
// check is a notice in `pnpm ratchet` (meldingen), never a violation, until the count is proven free of false alarms.
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function rootMet(naam: string, body: string): string {
  const root = mkdtempSync(path.join(tmpdir(), 'pgtap-plan-'));
  dirs.push(root);
  mkdirSync(path.join(root, 'db/tests'), { recursive: true });
  writeFileSync(
    path.join(root, 'db/tests', naam),
    `begin;\nset search_path = tap, public;\n${body}\nselect * from finish();\nrollback;\n`,
  );
  return root;
}

test('plan equal to the assertion count gives no notice', () => {
  const root = rootMet('goed.sql', "select plan(2);\nselect ok(true, 'a');\nselect is(1, 1, 'b');");
  expect(pgTapPlanMeldingen(root)).toEqual([]);
});

test('one assertion more than the plan is reported with both numbers', () => {
  const root = rootMet('te-veel.sql', "select plan(1);\nselect ok(true, 'a');\nselect is(1, 1, 'b');");
  expect(pgTapPlanMeldingen(root)).toEqual(['db/tests/te-veel.sql: plan(1) but 2 assertions counted']);
});

test('one assertion fewer than the plan is reported', () => {
  const root = rootMet('te-weinig.sql', "select plan(3);\nselect ok(true, 'a');\nselect is(1, 1, 'b');");
  expect(pgTapPlanMeldingen(root)).toEqual(['db/tests/te-weinig.sql: plan(3) but 2 assertions counted']);
});

test('setup selects and the finish call do not count', () => {
  const root = rootMet(
    'setup.sql',
    "select plan(1);\nselect pg_temp.maak_t('x');\nselect count(*) from app.t;\nselect ok(true, 'a');",
  );
  expect(pgTapPlanMeldingen(root)).toEqual([]);
});

test('assertions in a comment, a string or a dollar quote do not count', () => {
  const root = rootMet(
    'tekst.sql',
    "select plan(1);\n-- select ok(true, 'weg');\nselect ok($$\nselect ok(true)\n$$ is not null, 'a');",
  );
  expect(pgTapPlanMeldingen(root)).toEqual([]);
});

test('a multi-line assertion counts once', () => {
  const root = rootMet(
    'meerregelig.sql',
    "select plan(1);\nselect results_eq(\n  'select 1',\n  'select 1',\n  'a'\n);",
  );
  expect(pgTapPlanMeldingen(root)).toEqual([]);
});

test('without db/tests or a plan there is nothing to report', () => {
  const leeg = mkdtempSync(path.join(tmpdir(), 'pgtap-plan-leeg-'));
  dirs.push(leeg);
  expect(pgTapPlanMeldingen(leeg)).toEqual([]);
  expect(pgTapPlanMeldingen(rootMet('zonder-plan.sql', "select ok(true, 'a');"))).toEqual([]);
});

test('the ratchet runs it as a notice and not as a strict violation', () => {
  expect(Object.keys(meldingen)).toContain('pgtap-plan');
  expect(Object.keys(strikt)).not.toContain('pgtap-plan');
});
