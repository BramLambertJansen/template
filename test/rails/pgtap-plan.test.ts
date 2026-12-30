import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { messages, strict } from '../../scripts/kit/ratchet.mjs';

// Lesson #1100: `select plan(n);` that differs from the number of pgTAP assertions only shows in CI (`test:db`). A
// difference is a violation in `pnpm ratchet`; only a file with a statement that cannot be counted gives a notice.
const dirs: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function rootWith(name: string, body: string): string {
  const root = mkdtempSync(path.join(tmpdir(), 'pgtap-plan-'));
  dirs.push(root);
  mkdirSync(path.join(root, 'db/tests'), { recursive: true });
  writeFileSync(
    path.join(root, 'db/tests', name),
    `begin;\nset search_path = tap, public;\n${body}\nselect * from finish();\nrollback;\n`,
  );
  return root;
}

/**
 * The keys of the violations and the notices for one directory, through the channels of `pnpm ratchet`. A channel that is
 * not registered finds nothing, so on a version without the strict channel these tests fail on their expectation (#1100).
 */
async function planned(root: string): Promise<{ violations: string[]; notices: string[] }> {
  vi.spyOn(process, 'cwd').mockReturnValue(root);
  const violations = await Promise.all(channel(strict).map((run) => run()));
  const notices = await Promise.all(channel(messages).map((run) => run()));
  return { violations: violations.flat().map(({ key }) => key), notices: notices.flat() };
}

function channel<T>(channels: Record<string, T>): T[] {
  return Object.entries(channels).flatMap(([name, run]) => (name === 'pgtap-plan' ? [run] : []));
}

test('plan equal to the assertion count is green', async () => {
  const root = rootWith('good.sql', "select plan(2);\nselect ok(true, 'a');\nselect is(1, 1, 'b');");
  expect(await planned(root)).toEqual({ violations: [], notices: [] });
});

test('one assertion more than the plan is reported with both numbers', async () => {
  const root = rootWith('te-veel.sql', "select plan(1);\nselect ok(true, 'a');\nselect is(1, 1, 'b');");
  expect(await planned(root)).toEqual({
    violations: ['db/tests/te-veel.sql: plan(1) but 2 assertions counted'],
    notices: [],
  });
});

test('one assertion fewer than the plan is reported', async () => {
  const root = rootWith('te-weinig.sql', "select plan(3);\nselect ok(true, 'a');\nselect is(1, 1, 'b');");
  expect(await planned(root)).toEqual({
    violations: ['db/tests/te-weinig.sql: plan(3) but 2 assertions counted'],
    notices: [],
  });
});

test('setup selects and the finish call do not count', async () => {
  const root = rootWith(
    'setup.sql',
    "select plan(1);\nselect pg_temp.maak_t('x');\nselect count(*) from app.t;\nselect ok(true, 'a');",
  );
  expect(await planned(root)).toEqual({ violations: [], notices: [] });
});

test.each([
  "set_config('app.x', 'a', true)",
  "has_table_privilege('r', 'app.t', 'select')",
  "col_description('app.t'::regclass, 1)",
  "is_active('a')",
  "table_to_xml('app.t', true, false, '')",
])('the setup call %s is no assertion', async (call) => {
  const body = `select ${call};\nselect ok(true, 'a');`;
  expect(await planned(rootWith('good.sql', `select plan(1);\n${body}`))).toEqual({ violations: [], notices: [] });
  const { violations, notices } = await planned(rootWith('fout.sql', `select plan(2);\n${body}`));
  expect(violations).toEqual([]);
  expect(notices).toHaveLength(1);
});

test('setup statements without output and the finish call do not count', async () => {
  const root = rootWith(
    'setup.sql',
    "select plan(1);\ninsert into app.t select 1;\ndo $$ begin end $$;\nselect ok(true, 'a');",
  );
  expect(await planned(root)).toEqual({ violations: [], notices: [] });
});

test.each([
  ['select on its own line', "select\n  is(1, 1, 'a');\nselect ok(true, 'b');"],
  ['two assertions on one line', "select ok(true, 'a'); select ok(true, 'b');"],
  ['union all', "select ok(true, 'a')\nunion all\nselect ok(true, 'b');"],
  ['the schema name', "select tap.ok(true, 'a');\nselect tap.is(1, 1);"],
  ['less common assertions', "select is_definer('app', 'f', 'a');\nselect set_has('select 1', 'select 1');"],
])('%s: both assertions count', async (_name, body) => {
  expect(await planned(rootWith('vorm.sql', `select plan(2);\n${body}`))).toEqual({ violations: [], notices: [] });
  expect(await planned(rootWith('vorm.sql', `select plan(3);\n${body}`))).toEqual({
    violations: ['db/tests/vorm.sql: plan(3) but 2 assertions counted'],
    notices: [],
  });
});

test('assertions in a comment, a string or a dollar quote do not count', async () => {
  const root = rootWith(
    'tekst.sql',
    "select plan(1);\n-- select ok(true, 'weg');\nselect ok($$\nselect ok(true)\n$$ is not null, 'a');",
  );
  expect(await planned(root)).toEqual({ violations: [], notices: [] });
});

test('a multi-line assertion counts once', async () => {
  const root = rootWith(
    'meerregelig.sql',
    "select plan(1);\nselect results_eq(\n  'select 1',\n  'select 1',\n  'a'\n);",
  );
  expect(await planned(root)).toEqual({ violations: [], notices: [] });
});

test('without db/tests or a plan there is nothing to report', async () => {
  const empty = mkdtempSync(path.join(tmpdir(), 'pgtap-plan-leeg-'));
  dirs.push(empty);
  expect(await planned(empty)).toEqual({ violations: [], notices: [] });
  expect(await planned(rootWith('zonder-plan.sql', "select ok(true, 'a');"))).toEqual({ violations: [], notices: [] });
});

test.each([
  ['an assertion from rows on the same line', "select ok(g > 0, 'g') from generate_series(1, 3) g;"],
  ['an assertion from rows on a later line', "select ok(\n  g > 0,\n  'g'\n)\nfrom generate_series(1, 3) g;"],
  ['an assertion after a with', 'with u as (select 1) select is(count(*), 1::bigint) from u;\n'],
])('%s gives a notice instead of a violation', async (_name, body) => {
  expect(await planned(rootWith('rijen.sql', `select plan(3);\n${body}`))).toEqual({
    violations: [],
    notices: [
      'db/tests/rijen.sql: plan(3) but 1 assertions counted; not every statement can be counted, check the number by hand',
    ],
  });
});

test.each([
  ['a helper', "select pg_temp.assert_t('x');"],
  ['skip', "select skip('reason', 2);"],
  ['a query', 'select count(*) from app.t;'],
  ['an included file', '\\ir more.sql'],
  ['a psql condition', '\\if :x\n\\endif'],
])('%s that may print results gives a notice instead of a violation', async (_name, body) => {
  const { violations, notices } = await planned(rootWith('onbekend.sql', `select plan(3);\nselect ok(true);\n${body}`));
  expect(violations).toEqual([]);
  expect(notices).toHaveLength(1);
});

test.each([
  ['a subquery', 'select is((select count(*) from app.t), 0::bigint);'],
  ['a text', "select ok(true, 'select 1 from x');"],
  ['a dollar quote', 'select lives_ok($$ select 1 from app.t; $$);'],
  ['a comment', 'select ok(true); -- one from many'],
  ['a setup statement', 'select ok(true);\ninsert into app.t select g from generate_series(1, 3) g;'],
])('a "from" in %s does not make the count uncertain', async (_name, body) => {
  expect(await planned(rootWith('zeker.sql', `select plan(2);\n${body}`))).toEqual({
    violations: ['db/tests/zeker.sql: plan(2) but 1 assertions counted'],
    notices: [],
  });
});

test('the ratchet runs it as a strict channel and the committed files are green', async () => {
  expect(Object.keys(strict)).toContain('pgtap-plan');
  expect(Object.keys(messages)).toContain('pgtap-plan');
  expect(await planned(path.resolve(import.meta.dirname, '../..'))).toEqual({ violations: [], notices: [] });
});
