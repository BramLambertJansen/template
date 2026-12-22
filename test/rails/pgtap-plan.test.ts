import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { pgTapPlanMeldingen, pgTapPlanViolations } from '../../scripts/kit/check-policies.mjs';
import { meldingen, strikt } from '../../scripts/kit/ratchet.mjs';

// Lesson #1100: `select plan(n);` that differs from the number of pgTAP assertions only shows in CI (`test:db`). A
// difference is a violation in `pnpm ratchet`; only a file whose assertions select from rows gives a notice.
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

/** The keys of the violations and the notices for one directory. */
function planned(root: string): { violations: string[]; notices: string[] } {
  return { violations: pgTapPlanViolations(root).map(({ key }) => key), notices: pgTapPlanMeldingen(root) };
}

test('plan equal to the assertion count is green', () => {
  const root = rootMet('goed.sql', "select plan(2);\nselect ok(true, 'a');\nselect is(1, 1, 'b');");
  expect(planned(root)).toEqual({ violations: [], notices: [] });
});

test('one assertion more than the plan is reported with both numbers', () => {
  const root = rootMet('te-veel.sql', "select plan(1);\nselect ok(true, 'a');\nselect is(1, 1, 'b');");
  expect(planned(root)).toEqual({
    violations: ['db/tests/te-veel.sql: plan(1) but 2 assertions counted'],
    notices: [],
  });
});

test('one assertion fewer than the plan is reported', () => {
  const root = rootMet('te-weinig.sql', "select plan(3);\nselect ok(true, 'a');\nselect is(1, 1, 'b');");
  expect(planned(root)).toEqual({
    violations: ['db/tests/te-weinig.sql: plan(3) but 2 assertions counted'],
    notices: [],
  });
});

test('setup selects and the finish call do not count', () => {
  const root = rootMet(
    'setup.sql',
    "select plan(1);\nselect pg_temp.maak_t('x');\nselect count(*) from app.t;\nselect ok(true, 'a');",
  );
  expect(planned(root)).toEqual({ violations: [], notices: [] });
});

test('assertions in a comment, a string or a dollar quote do not count', () => {
  const root = rootMet(
    'tekst.sql',
    "select plan(1);\n-- select ok(true, 'weg');\nselect ok($$\nselect ok(true)\n$$ is not null, 'a');",
  );
  expect(planned(root)).toEqual({ violations: [], notices: [] });
});

test('a multi-line assertion counts once', () => {
  const root = rootMet(
    'meerregelig.sql',
    "select plan(1);\nselect results_eq(\n  'select 1',\n  'select 1',\n  'a'\n);",
  );
  expect(planned(root)).toEqual({ violations: [], notices: [] });
});

test('without db/tests or a plan there is nothing to report', () => {
  const leeg = mkdtempSync(path.join(tmpdir(), 'pgtap-plan-leeg-'));
  dirs.push(leeg);
  expect(planned(leeg)).toEqual({ violations: [], notices: [] });
  expect(planned(rootMet('zonder-plan.sql', "select ok(true, 'a');"))).toEqual({ violations: [], notices: [] });
});

test.each([
  ['on the same line', "select ok(g > 0, 'g') from generate_series(1, 3) g;"],
  ['on a later line', "select ok(\n  g > 0,\n  'g'\n)\nfrom generate_series(1, 3) g;"],
])('an assertion that selects from rows %s gives a notice instead of a violation', (_name, assertion) => {
  expect(planned(rootMet('rijen.sql', `select plan(3);\n${assertion}`))).toEqual({
    violations: [],
    notices: [
      'db/tests/rijen.sql: plan(3) but 1 assertions counted; an assertion selects from rows, check the number by hand',
    ],
  });
});

test.each([
  ['a subquery', 'select is((select count(*) from app.t), 0::bigint);'],
  ['a text', "select ok(true, 'select 1 from x');"],
  ['a dollar quote', 'select lives_ok($$ select 1 from app.t; $$);'],
  ['a comment', 'select ok(true); -- one from many'],
  ['a setup statement', 'select ok(true);\ninsert into app.t select g from generate_series(1, 3) g;'],
])('a "from" in %s does not make the count uncertain', (_name, body) => {
  expect(planned(rootMet('zeker.sql', `select plan(2);\n${body}`))).toEqual({
    violations: ['db/tests/zeker.sql: plan(2) but 1 assertions counted'],
    notices: [],
  });
});

test('the ratchet runs it as a strict channel and the committed files are green', () => {
  expect(Object.keys(strikt)).toContain('pgtap-plan');
  expect(Object.keys(meldingen)).toContain('pgtap-plan');
  expect(planned(path.resolve(import.meta.dirname, '../..'))).toEqual({ violations: [], notices: [] });
});
