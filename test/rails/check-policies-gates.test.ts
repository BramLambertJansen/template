import { expect, test } from 'vitest';
import { policiesWithoutTest } from '../../scripts/kit/check-policies.mjs';

// Migration gates, part D (spec migratiepoorten, AC-10): a policy name only counts as a string literal `'<name>: …'`
// in a real assert. Not in a comment (line, block, or after code on the same line), not in pass, skip, todo or diag
// and not in a $$ body or do block. Every negative case sits beside a valid assert of another policy ('zeker'), so
// that the outcome is only the negative case.
const CERTAIN = "select ok(true, 'sure: counts');";

test.each([
  ['line comment', "-- 'p_select_own: later'"],
  ['block comment', "/* 'p_select_own: x' */"],
  ['block comment over several lines', "/*\n  select ok(true, 'p_select_own: x');\n*/"],
  ['after code on the same line', "select ok(true, 'a: x'); -- 'p_select_own: y'"],
  ['pass', "select pass('p_select_own: x');"],
  ['skip', "select skip('p_select_own: x', 1);"],
  ['todo', "select todo('p_select_own: x', 1);"],
  ['diag', "select diag('p_select_own: x');"],
  ['pass with the description on a continuation line', "select pass(\n  'p_select_own: x'\n);"],
  [
    'a $$ body',
    "create function pg_temp.f() returns text language sql as $$\n  select ok(true, 'p_select_own: x')\n$$;",
  ],
  ['a do block', "do $$ begin perform ok(true, 'p_select_own: x'); end $$;"],
])('migratiepoorten/AC-10: the name does not count in %s', (_name, text) => {
  expect(policiesWithoutTest(['sure', 'p_select_own'], [`${CERTAIN}\n${text}\n`])).toStrictEqual(['p_select_own']);
});

test('migratiepoorten/AC-10: the name does count in ok, is, results_eq, a helper argument and a continuation line', () => {
  const source = [
    "select ok(true, 'p_ok: x');",
    "select is(1, 1, 'p_is: x');",
    "select results_eq('select 1', 'select 1', 'p_results: x');",
    "select is(pg_temp.rows_as('u', 'select 1'), '1', 'p_helper: x');",
    "select ok(\n  true,\n  'p_continued: description on a continuation line'\n);",
    "select ok(true, 'p_streepjes: a -- b');",
    "-- 'p_comment_only: x'",
  ].join('\n');

  expect(
    policiesWithoutTest(
      ['p_ok', 'p_is', 'p_results', 'p_helper', 'p_continued', 'p_streepjes', 'p_comment_only'],
      [source],
    ),
  ).toStrictEqual(['p_comment_only']);
});
