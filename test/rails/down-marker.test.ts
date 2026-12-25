import { describe, expect, test } from 'vitest';
import { migratieVormRegels } from '../../scripts/kit/check-migrations.mjs';
import { downRegel, secdefRegels } from '../../scripts/kit/check-secdef.mjs';

// migratiepoorten/AC-14: the down marker is what dbmate takes for one (`--`, optional whitespace, `migrate:down`, then
// whitespace or the end of the file; whitespace as in Go, so no no-break space). One table of markers: after a line that
// is no marker both checks must still read the text as up; after a marker check:secdef reads nothing and
// check:migrations reports SQL after the marker. A line that only looks like the marker is itself an error.
const NAAM = 'x.sql';
const PAD = `db/migrations/${NAAM}`;

// Each has exactly one fault: the function lacks only its owner, the alter only keeps RLS on.
const DEFINER = "create function app.f() returns int language sql security definer set search_path = '' as 'select 1';";
const RLS_OFF = 'alter table public.t disable row level security;';

const OWNER = (regel: number): string =>
  `${PAD}:${String(regel)}: app.f is security definer without owner app_definer; put \`alter function app.f(…) owner to app_definer\` in the same migration`;
const UIT = (regel: number): string =>
  `${PAD}:${String(regel)}: disable row level security is not allowed; allowed: RLS stays enabled and forced, do not turn it off (R-DB-05)`;
const NA_DOWN = (regel: number): string =>
  `${PAD}:${String(regel)}: SQL after -- migrate:down; allowed: only comments and whitespace, because a migration has no down (R-DB-07)`;

const LIJKT = (regel: number): string =>
  `${PAD}:${String(regel)}: looks like -- migrate:down, but dbmate does not take it for the marker and runs what follows as up; allowed: exactly \`-- migrate:down\` on its own line (R-DB-07)`;

interface Geval {
  geval: string;
  markering: string;
  isMarkering: boolean;
  /** The line break of the whole file. */
  einde: string;
  /** The line of the statement that follows the candidate marker, counted by hand. */
  regel: number;
}

const geen = (geval: string, markering: string): Geval => ({
  geval,
  markering,
  isMarkering: false,
  einde: '\n',
  regel: 3,
});
const wel = (geval: string, markering: string, afwijkend: Partial<Pick<Geval, 'einde' | 'regel'>> = {}): Geval => ({
  geval,
  markering,
  isMarkering: true,
  einde: '\n',
  regel: 3,
  ...afwijkend,
});

const GEVALLEN: Geval[] = [
  geen('migrate:downx', '-- migrate:downx'),
  geen('migrate:down followed by a colon', '-- migrate:down:'),
  geen('a no-break space after migrate:down', '-- migrate:down\u00a0x'),
  geen('a no-break space before migrate:down', '--\u00a0migrate:down'),
  geen('a marker after a lone carriage return', '-- x\r-- migrate:down'),
  geen('a marker after a line separator', '-- x\u2028-- migrate:down'),
  geen('an indented marker', '  -- migrate:down'),
  geen('upper case', '-- MIGRATE:DOWN'),
  geen('three dashes', '--- migrate:down'),
  geen('a space after the colon', '-- migrate: down'),
  geen('a space before the colon', '-- migrate :down'),
  geen('no colon', '-- migrate down'),
  wel('the plain marker', '-- migrate:down'),
  wel('a tab after --', '--\tmigrate:down'),
  wel('a form feed on both sides', '--\fmigrate:down\f'),
  wel('a trailing space', '-- migrate:down '),
  wel('a trailing tab', '-- migrate:down\t'),
  wel('an option', '-- migrate:down transaction:false'),
  wel('CRLF line breaks', '-- migrate:down', { einde: '\r\n' }),
  wel('no space after --', '--migrate:down'),
  wel('-- and migrate:down on two lines', '--\nmigrate:down', { regel: 4 }),
];

const sqlMet = ({ markering, einde }: Geval, statement: string): string =>
  ['-- migrate:up', markering, statement, ''].join(einde);

describe.each(GEVALLEN)('migratiepoorten/AC-14: $geval', (geval) => {
  const oordeel = geval.isMarkering ? 'is the marker' : 'is no marker';

  test(`migratiepoorten/AC-14: ${geval.geval} ${oordeel} for check:secdef`, () => {
    const sql = sqlMet(geval, DEFINER);
    expect(secdefRegels([{ naam: NAAM, sql }])).toStrictEqual(geval.isMarkering ? [] : [OWNER(geval.regel)]);
  });

  test(`migratiepoorten/AC-14: ${geval.geval} ${oordeel} for check:migrations`, () => {
    const sql = sqlMet(geval, RLS_OFF);
    const verwacht = geval.isMarkering ? [NA_DOWN(geval.regel)] : [LIJKT(2), UIT(geval.regel)];
    expect(migratieVormRegels([{ naam: NAAM, sql }])).toStrictEqual(verwacht);
  });
});

test('migratiepoorten/AC-14: the marker at the end of the file without a newline is the marker', () => {
  const sql = `-- migrate:up\n${DEFINER}\n-- migrate:down`;

  expect(downRegel(sql)).toBe(2);
  // The text before it is still up, and there is nothing after it.
  expect(secdefRegels([{ naam: NAAM, sql }])).toStrictEqual([OWNER(2)]);
  expect(migratieVormRegels([{ naam: NAAM, sql }])).toStrictEqual([]);
});

// Without the error on the marker line nothing would refuse this file: a drop of a table from the same file is allowed.
test('migratiepoorten/AC-14: a mistyped marker before a drop of a new table fails on the marker line', () => {
  const sql = '-- migrate:up\ncreate table app.n (id int);\n-- migrate:down:\ndrop table app.n;\n';

  expect(migratieVormRegels([{ naam: NAAM, sql }])).toStrictEqual([LIJKT(3)]);
});

test('migratiepoorten/AC-14: SQL after a lone carriage return on the marker line is SQL after the marker', () => {
  const sql = '-- migrate:up\n-- migrate:down transaction:false\rdrop table x;\n';

  expect(migratieVormRegels([{ naam: NAAM, sql }])).toStrictEqual([NA_DOWN(2)]);
});

test('migratiepoorten/AC-14: a marker on two lines with only comments after it is green', () => {
  const sql = '-- migrate:up\n--\nmigrate:down\n-- migrate:downx is only a comment here\n';

  expect(migratieVormRegels([{ naam: NAAM, sql }])).toStrictEqual([]);
});

// Postgres ends a comment at a lone \r, so what follows on that line is SQL.
describe('migratiepoorten/AC-14: a comment ends at a lone carriage return', () => {
  test('migratiepoorten/AC-14: SQL after it in the down section is SQL after the marker', () => {
    const sql = '-- migrate:up\n-- migrate:down\n-- x\rdrop table x;\n';

    expect(migratieVormRegels([{ naam: NAAM, sql }])).toStrictEqual([NA_DOWN(3)]);
  });

  test.each(['-- x', '-- migrate:downx'])(
    'migratiepoorten/AC-14: check:secdef reads the function after %s',
    (comment) => {
      const sql = `-- migrate:up\n${comment}\r${DEFINER}\n`;

      expect(secdefRegels([{ naam: NAAM, sql }])).toStrictEqual([OWNER(2)]);
    },
  );
});

test('migratiepoorten/AC-14: a comment that starts with the words "migrate down" is green', () => {
  const sql = '-- migrate:up\n-- migrate down the old rows\ncreate table app.n (id int);\n';

  expect(migratieVormRegels([{ naam: NAAM, sql }])).toStrictEqual([]);
});

// Apart from the table: Postgres refuses a byte order mark, so the statement after it starts on another line.
test('migratiepoorten/AC-14: a byte order mark before the dashes is no marker for check:migrations', () => {
  const sql = '-- migrate:up\n\ufeff-- migrate:down\ncreate table app.n (id int);\n';

  expect(migratieVormRegels([{ naam: NAAM, sql }])).toStrictEqual([LIJKT(2)]);
});
