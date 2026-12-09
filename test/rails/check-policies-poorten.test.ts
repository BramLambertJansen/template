import { expect, test } from 'vitest';
import { policiesZonderTest } from '../../scripts/kit/check-policies.mjs';

// Migration gates, part D (spec migratiepoorten, AC-10): a policy name only counts as a string literal `'<naam>: …'`
// in a real assert. Not in a comment (line, block, or after code on the same line), not in pass, skip, todo or diag
// and not in a $$ body or do block. Every negative case sits beside a valid assert of another policy ('zeker'), so
// that the outcome is only the negative case.
const ZEKER = "select ok(true, 'zeker: telt');";

test.each([
  ['regelcommentaar', "-- 'p_select_own: later'"],
  ['blokcommentaar', "/* 'p_select_own: x' */"],
  ['blokcommentaar over meer regels', "/*\n  select ok(true, 'p_select_own: x');\n*/"],
  ['na code op dezelfde regel', "select ok(true, 'a: x'); -- 'p_select_own: y'"],
  ['pass', "select pass('p_select_own: x');"],
  ['skip', "select skip('p_select_own: x', 1);"],
  ['todo', "select todo('p_select_own: x', 1);"],
  ['diag', "select diag('p_select_own: x');"],
  ['pass met de beschrijving op een vervolgregel', "select pass(\n  'p_select_own: x'\n);"],
  [
    'een $$-body',
    "create function pg_temp.f() returns text language sql as $$\n  select ok(true, 'p_select_own: x')\n$$;",
  ],
  ['een do-blok', "do $$ begin perform ok(true, 'p_select_own: x'); end $$;"],
])('migratiepoorten/AC-10: de naam telt niet in %s', (_naam, tekst) => {
  expect(policiesZonderTest(['zeker', 'p_select_own'], [`${ZEKER}\n${tekst}\n`])).toStrictEqual(['p_select_own']);
});

test('migratiepoorten/AC-10: de naam telt wel in ok, is, results_eq, een helper-argument en een vervolgregel', () => {
  const bron = [
    "select ok(true, 'p_ok: x');",
    "select is(1, 1, 'p_is: x');",
    "select results_eq('select 1', 'select 1', 'p_results: x');",
    "select is(pg_temp.rows_as('u', 'select 1'), '1', 'p_helper: x');",
    "select ok(\n  true,\n  'p_vervolg: beschrijving op een vervolgregel'\n);",
    "select ok(true, 'p_streepjes: a -- b');",
    "-- 'p_alleen_commentaar: x'",
  ].join('\n');

  expect(
    policiesZonderTest(
      ['p_ok', 'p_is', 'p_results', 'p_helper', 'p_vervolg', 'p_streepjes', 'p_alleen_commentaar'],
      [bron],
    ),
  ).toStrictEqual(['p_alleen_commentaar']);
});
