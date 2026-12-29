import { describe, expect, test } from 'vitest';
import { migrationFormLines } from '../../scripts/kit/check-migrations.mjs';
import { downLine, secdefLines } from '../../scripts/kit/check-secdef.mjs';

// migratiepoorten/AC-14: the down marker is what dbmate takes for one (`--`, optional whitespace, `migrate:down`, then
// whitespace or the end of the file; whitespace as in Go, so no no-break space). One table of markers: after a line that
// is no marker both checks must still read the text as up; after a marker check:secdef reads nothing and
// check:migrations reports SQL after the marker. A line that only looks like the marker is itself an error.
const NAME = 'x.sql';
const PATH = `db/migrations/${NAME}`;

// Each has exactly one fault: the function lacks only its owner, the alter only keeps RLS on.
const DEFINER = "create function app.f() returns int language sql security definer set search_path = '' as 'select 1';";
const RLS_OFF = 'alter table public.t disable row level security;';

const OWNER = (line: number): string =>
  `${PATH}:${String(line)}: app.f is security definer without owner app_definer; put \`alter function app.f(…) owner to app_definer\` in the same migration`;
const OFF = (line: number): string =>
  `${PATH}:${String(line)}: disable row level security is not allowed; allowed: RLS stays enabled and forced, do not turn it off (R-DB-05)`;
const AFTER_DOWN = (line: number): string =>
  `${PATH}:${String(line)}: SQL after -- migrate:down; allowed: only comments and whitespace, because a migration has no down (R-DB-07)`;

const LOOKS_LIKE = (line: number): string =>
  `${PATH}:${String(line)}: looks like -- migrate:down, but dbmate does not take it for the marker and runs what follows as up; allowed: exactly \`-- migrate:down\` on its own line (R-DB-07)`;

interface TestCase {
  testCase: string;
  marking: string;
  isMarking: boolean;
  /** The line break of the whole file. */
  end: string;
  /** The line of the statement that follows the candidate marker, counted by hand. */
  line: number;
}

const none = (testCase: string, marking: string): TestCase => ({
  testCase,
  marking,
  isMarking: false,
  end: '\n',
  line: 3,
});
const positive = (
  testCase: string,
  marking: string,
  deviating: Partial<Pick<TestCase, 'einde' | 'regel'>> = {},
): TestCase => ({
  testCase,
  marking,
  isMarking: true,
  end: '\n',
  line: 3,
  ...deviating,
});

const CASES: TestCase[] = [
  none('migrate:downx', '-- migrate:downx'),
  none('migrate:down followed by a colon', '-- migrate:down:'),
  none('a no-break space after migrate:down', '-- migrate:down\u00a0x'),
  none('a no-break space before migrate:down', '--\u00a0migrate:down'),
  none('a marker after a lone carriage return', '-- x\r-- migrate:down'),
  none('a marker after a line separator', '-- x\u2028-- migrate:down'),
  none('an indented marker', '  -- migrate:down'),
  none('upper case', '-- MIGRATE:DOWN'),
  none('three dashes', '--- migrate:down'),
  none('a space after the colon', '-- migrate: down'),
  none('a space before the colon', '-- migrate :down'),
  none('no colon', '-- migrate down'),
  positive('the plain marker', '-- migrate:down'),
  positive('a tab after --', '--\tmigrate:down'),
  positive('a form feed on both sides', '--\fmigrate:down\f'),
  positive('a trailing space', '-- migrate:down '),
  positive('a trailing tab', '-- migrate:down\t'),
  positive('an option', '-- migrate:down transaction:false'),
  positive('CRLF line breaks', '-- migrate:down', { einde: '\r\n' }),
  positive('no space after --', '--migrate:down'),
  positive('-- and migrate:down on two lines', '--\nmigrate:down', { regel: 4 }),
];

const sqlWith = ({ marking, end }: TestCase, statement: string): string =>
  ['-- migrate:up', marking, statement, ''].join(end);

describe.each(CASES)('migratiepoorten/AC-14: $geval', (testCase) => {
  const verdict = testCase.isMarking ? 'is the marker' : 'is no marker';

  test(`migratiepoorten/AC-14: ${testCase.testCase} ${verdict} for check:secdef`, () => {
    const sql = sqlWith(testCase, DEFINER);
    expect(secdefLines([{ name: NAME, sql }])).toStrictEqual(testCase.isMarking ? [] : [OWNER(testCase.line)]);
  });

  test(`migratiepoorten/AC-14: ${testCase.testCase} ${verdict} for check:migrations`, () => {
    const sql = sqlWith(testCase, RLS_OFF);
    const expected = testCase.isMarking ? [AFTER_DOWN(testCase.line)] : [LOOKS_LIKE(2), OFF(testCase.line)];
    expect(migrationFormLines([{ name: NAME, sql }])).toStrictEqual(expected);
  });
});

test('migratiepoorten/AC-14: the marker at the end of the file without a newline is the marker', () => {
  const sql = `-- migrate:up\n${DEFINER}\n-- migrate:down`;

  expect(downLine(sql)).toBe(2);
  // The text before it is still up, and there is nothing after it.
  expect(secdefLines([{ name: NAME, sql }])).toStrictEqual([OWNER(2)]);
  expect(migrationFormLines([{ name: NAME, sql }])).toStrictEqual([]);
});

// Without the error on the marker line nothing would refuse this file: a drop of a table from the same file is allowed.
test('migratiepoorten/AC-14: a mistyped marker before a drop of a new table fails on the marker line', () => {
  const sql = '-- migrate:up\ncreate table app.n (id int);\n-- migrate:down:\ndrop table app.n;\n';

  expect(migrationFormLines([{ name: NAME, sql }])).toStrictEqual([LOOKS_LIKE(3)]);
});

test('migratiepoorten/AC-14: SQL after a lone carriage return on the marker line is SQL after the marker', () => {
  const sql = '-- migrate:up\n-- migrate:down transaction:false\rdrop table x;\n';

  expect(migrationFormLines([{ name: NAME, sql }])).toStrictEqual([AFTER_DOWN(2)]);
});

test('migratiepoorten/AC-14: a marker on two lines with only comments after it is green', () => {
  const sql = '-- migrate:up\n--\nmigrate:down\n-- migrate:downx is only a comment here\n';

  expect(migrationFormLines([{ name: NAME, sql }])).toStrictEqual([]);
});

// Postgres ends a comment at a lone \r, so what follows on that line is SQL.
describe('migratiepoorten/AC-14: a comment ends at a lone carriage return', () => {
  test('migratiepoorten/AC-14: SQL after it in the down section is SQL after the marker', () => {
    const sql = '-- migrate:up\n-- migrate:down\n-- x\rdrop table x;\n';

    expect(migrationFormLines([{ name: NAME, sql }])).toStrictEqual([AFTER_DOWN(3)]);
  });

  test.each(['-- x', '-- migrate:downx'])(
    'migratiepoorten/AC-14: check:secdef reads the function after %s',
    (comment) => {
      const sql = `-- migrate:up\n${comment}\r${DEFINER}\n`;

      expect(secdefLines([{ name: NAME, sql }])).toStrictEqual([OWNER(2)]);
    },
  );
});

test('migratiepoorten/AC-14: a comment that starts with the words "migrate down" is green', () => {
  const sql = '-- migrate:up\n-- migrate down the old rows\ncreate table app.n (id int);\n';

  expect(migrationFormLines([{ name: NAME, sql }])).toStrictEqual([]);
});

// Apart from the table: Postgres refuses a byte order mark, so the statement after it starts on another line.
test('migratiepoorten/AC-14: a byte order mark before the dashes is no marker for check:migrations', () => {
  const sql = '-- migrate:up\n\ufeff-- migrate:down\ncreate table app.n (id int);\n';

  expect(migrationFormLines([{ name: NAME, sql }])).toStrictEqual([LOOKS_LIKE(2)]);
});
