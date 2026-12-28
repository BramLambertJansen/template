import { readFileSync } from 'node:fs';
import { afterAll, describe, expect, test } from 'vitest';
import { jobLines } from '../../scripts/kit/ci-cause.mjs';
import { foutUittreksel, leesPr } from '../../scripts/kit/pr-log.mjs';
import { HEAD, cli, project, removeProjects } from './early-tests-project.ts';

// Spec ci-log point 10: the cause of a red CI job. The fixtures are shortened real job logs.

const ESC = String.fromCharCode(27);
const ANSI = new RegExp(`${ESC}\\[[0-9;]*m`, 'g');
const STAMP = /^\d{4}-\d\d-\d\dT[\d:.]+Z /;
const EXIT = '##[error]Process completed with exit code 1.';

/** `jobLines` over `lines`; a throw becomes a line, so that the test fails on its assertion and shows the message. */
function causes(lines: readonly string[]): string[] {
  try {
    return jobLines(lines.join('\n'), foutUittreksel);
  } catch (error) {
    return [`threw: ${String(error)}`];
  }
}
const excerptOf = (lines: readonly string[]): string[] => foutUittreksel(lines.join('\n'));
const plain = (line: string): string => line.replace(STAMP, '').replace(ANSI, '');

function fixture(name: string): string[] {
  const url = new URL(`./fixtures/ci-cause/${name}.json`, import.meta.url);
  const data: unknown = JSON.parse(readFileSync(url, 'utf8'));
  if (typeof data !== 'object' || data === null || !('lines' in data) || !Array.isArray(data.lines))
    throw new Error(`fixture without lines: ${name}`);
  return data.lines.map(String);
}

/** The index of the first line whose text (without timestamp and ANSI) contains `part`; fails the test without one. */
function indexOf(lines: readonly string[], part: string): number {
  const index = lines.findIndex((line) => plain(line).includes(part));
  expect(index, `fixture line with ${part}`).toBeGreaterThanOrEqual(0);
  return index;
}

/** `lines` with the line that contains `part` replaced by `by` (none: removed). */
function swap(lines: readonly string[], part: string, ...by: string[]): string[] {
  return lines.toSpliced(indexOf(lines, part), 1, ...by);
}

/** `lines` with `extra` in front of the line that contains `part`. */
function insert(lines: readonly string[], part: string, ...extra: string[]): string[] {
  return lines.toSpliced(indexOf(lines, part), 0, ...extra);
}

/** The first segment: everything up to and including the first `##[error]`. */
const segment = (lines: readonly string[]): string[] => lines.slice(0, indexOf(lines, '##[error]') + 1);

const TSC = [
  "src/core/api/http/create-app.ts:104:72 TS2322: Type 'Record<string, string | undefined>' is not assignable to type 'Record<string, string>'.",
  "  'string' index signatures are incompatible.",
  "  Type 'string | undefined' is not assignable to type 'string'.",
];

const DEPRECATED =
  '`message` is deprecated. This parameter is deprecated. Use `error` instead (@typescript-eslint/no-deprecated)';
const ESLINT = [`src/shared/schemas/auth.ts:53:5 ${DEPRECATED}`, `src/shared/schemas/auth.ts:72:5 ${DEPRECATED}`];

const AC20 = 'english-conversion-comments/AC-20';
const AC21 = 'english-conversion-strings/AC-21: part O against its fixture > english-conversion-strings/AC-21';
const UNIT = [
  'test/scripts/english-comments-o.test.ts:285:83',
  `  unit  test/scripts/english-comments-o.test.ts > ${AC20}: the head against the part O fixture > ${AC20}: test/rails/check-schillen.test.ts still names its AC ids of the base`,
  "  AssertionError: test/rails/check-schillen.test.ts: AC ids named at the base but no longer named: expected [ 'english-conversion-rulebook/AC-16' ] to deeply equal []",
  '  - []',
  '  + [',
  '  +   "english-conversion-rulebook/AC-16",',
  '  + ]',
  'test/scripts/helpers/english-part.ts:402:51',
  `  unit  test/scripts/english-strings-o.test.ts > ${AC21}: no stale finding`,
  '  AssertionError: expected [ Array(1) ] to deeply equal []',
  '  - []',
  '  + [',
  '  +   "test/rails/check-schillen.test.ts: kept parsed-dutch entry gone: english-conversion-rulebook/AC-16: nieuw-scherm still quotes \\"Een tweede schil\\" together with docs/gouden-pad.md",',
  '  + ]',
  'test/scripts/helpers/english-part.ts:402:51',
  `  unit  test/scripts/english-strings-o.test.ts > ${AC21}: no lost finding`,
  '  AssertionError: expected [ Array(1) ] to deeply equal []',
  '  - []',
  '  + [',
  '  +   "test/rails/check-schillen.test.ts: english-conversion-rulebook/AC-16 lost",',
  '  + ]',
];

const ROUTES = 'int  test/security/routes.int.test.ts > security/AC';
const INPUT = (route: string): string =>
  `  ${ROUTES}-6: invalid input > security/AC-6: invalid input on ${route} gives 400 VALIDATION and the handler did not run`;
type Rights = { ac: string; group: string; role: string; code: string; id: string };
const rights = ({ ac, group, role, code, id }: Rights): string[] => [
  'test/security/routes.int.test.ts:79:5',
  `  ${ROUTES}-${ac}: ${group} > security/AC-${ac}: ${role} on PATCH /customers/:id gives 403 ${code} and the handler did not run`,
  `  AssertionError: AC-${ac} PATCH /customers/:id: {"code":"VALIDATION","requestId":"${id}"}: expected { status: 400, code: 'VALIDATION' } to strictly equal { status: 403, code: '${code}' }`,
  `  -   "code": "${code}",`,
  '  -   "status": 403,',
  '  +   "code": "VALIDATION",',
  '  +   "status": 400,',
];
const INT = [
  ...rights({
    ac: '4',
    group: 'rights per permission and role',
    role: 'zonderRol',
    code: 'FORBIDDEN',
    id: '8c5bccba-aa3f-44ed-852d-6e9549112623',
  }),
  ...rights({
    ac: '5',
    group: 'MFA for admin roles',
    role: 'adminZonderMfa',
    code: 'MFA_REQUIRED',
    id: '2a703d3a-dcd9-4565-86b1-06d93fafef11',
  }),
  'test/security/fixtures.ts:287:11',
  INPUT('POST /customers'),
  INPUT('PATCH /customers/:id'),
  "  Error: add a sample to test/security/resources.ts (field 'email', type 'nullable')",
  'test/security/routes.int.test.ts:368:43',
  `  ${ROUTES}-1: the whole route registry > security/AC-1: every route from routes is iterated by AC-2 to AC-6; the number of iterations is routes.length`,
  "  AssertionError: AC-6: expected [ 'DELETE /accounts/:id', …(23) ] to strictly equal [ 'DELETE /accounts/:id', …(25) ]",
  '  -   "PATCH /customers/:id",',
  '  -   "POST /customers",',
];

const E2E = [
  'e2e/accounts.spec.ts:82:87',
  '  accounts/AC-2 en accounts/AC-10: een user logt in, ziet Home en logt uit; daarna is de sessie weg',
  '  Error: expect(locator).toHaveText(expected) failed',
  '  +   "Klanten",',
];

const SNAPSHOT =
  '✗ check:snapshot: generated files differ from the migrations → run pnpm db:generate and commit the result (without docker, in a cloud session: pnpm pr:snapshot <nr>, or pnpm db:generate --van-pr <nr>).';

/** A vitest run outside `gate:fast` with the given blocks. */
const vitest = (tests: number, ...body: string[]): string[] => [
  `⎯⎯⎯⎯⎯⎯⎯ Failed Tests ${String(tests)} ⎯⎯⎯⎯⎯⎯⎯`,
  '',
  ...body,
  ' Test Files  1 failed (1)',
  EXIT,
];
const block = (name: string, message: string, ...rest: string[]): string[] => [
  ` FAIL  unit  test/a.test.ts > ${name}`,
  message,
  ...rest,
  '',
  ' ❯ test/a.test.ts:4:2',
  '',
];

/** An eslint run outside `gate:fast` with one finding and the given summary. */
const eslint = (summary: string, ...extra: string[]): string[] => [
  '/home/runner/work/template/template/src/a.ts',
  '  1:1  error  x is bad  no-x',
  '',
  summary,
  ...extra,
  EXIT,
];

/** A `gate:fast` run in which every script of `outputs` is red. */
function gateFast(outputs: Readonly<Record<string, readonly string[]>>): string[] {
  const names = Object.keys(outputs);
  const red = `✗ gate:fast (checks) red: ${names.join(', ')}`;
  return [
    red,
    ...names.flatMap((name) => [`── ${name} ──`, ...(outputs[name] ?? [])]),
    '✓ format:check (1.0 s)',
    ...names.map((name) => `✗ ${name} (1.0 s)`),
    red,
    '[ELIFECYCLE] Command failed with exit code 1.',
    EXIT,
  ];
}

describe('ci-log/AC-11: red scripts in gate:fast', () => {
  test('ci-log/AC-11: a red typecheck gives the red script and the tsc cause with its reason', () => {
    expect(causes(fixture('gate-fast-typecheck'))).toStrictEqual(['red: typecheck', 'typecheck:', ...TSC]);
  });

  test('ci-log/AC-11: red unit tests give one vitest cause per failing test', () => {
    expect(causes(fixture('gate-fast-unit'))).toStrictEqual(['red: test:unit', 'test:unit:', ...UNIT]);
  });

  test('ci-log/AC-11: red lint next to a red check:budget gives causes, the last lines, … and the excerpt', () => {
    const lines = fixture('gate-fast-lint-budget');
    const from = indexOf(lines, 'effort.architect');
    const budget = lines.slice(from, indexOf(lines, 'over budget:') + 1).map(plain);
    expect(budget.filter((line) => line !== '')).toHaveLength(15);

    expect(causes(lines)).toStrictEqual([
      'red: lint, check:budget',
      'lint:',
      ...ESLINT,
      'check:budget:',
      '… (9 lines left out)',
      ...budget.filter((line) => line !== ''),
      '…',
      ...excerptOf(segment(lines)),
    ]);
  });
});

describe('ci-log/AC-12: red tools outside gate:fast', () => {
  test('ci-log/AC-12: a red integration test gives message, difference lines and frame per failing test', () => {
    expect(causes(fixture('gate-slow-int'))).toStrictEqual(INT);
  });

  test('ci-log/AC-12: a red e2e test gives frame, title, error and difference lines, no log of a service', () => {
    expect(causes(fixture('gate-slow-e2e'))).toStrictEqual(E2E);
  });

  test('ci-log/AC-12: a red check:snapshot gives its one line', () => {
    expect(causes(fixture('gate-slow-snapshot'))).toStrictEqual([SNAPSHOT]);
  });

  test('ci-log/AC-12: a red typecheck in check:new-resource gives the tsc cause', () => {
    expect(causes(fixture('new-resource-typecheck'))).toStrictEqual(TSC);
  });

  test.each(['failure', 'cancelled'])('ci-log/AC-12: an aggregator (%s) gives its one line', (state) => {
    const lines = [
      '##[group]Run if [ "$RESULT" != "success" ]; then',
      '  echo "::error title=gate:fast::a part of gate:fast is $RESULT"',
      '##[endgroup]',
      `##[error]a part of gate:fast is ${state}`,
      EXIT,
      'Cleaning up orphan processes',
    ];
    expect(causes(lines)).toStrictEqual([`a part of gate:fast is ${state}`]);
  });

  test('ci-log/AC-12: the path prefixes of the runners are dropped', () => {
    const tmp = eslint('✖ 1 problem (1 error, 0 warnings)');
    const lines = swap(tmp, '/home/runner', '/tmp/new-resource-Ab12/src/a.ts');
    expect(causes(lines)).toStrictEqual(['src/a.ts:1:1 x is bad (no-x)']);
    const repo = vitest(1, ...block('t', 'Error: boom'));
    expect(causes(swap(repo, '❯', ' ❯ /repo/test/a.test.ts:4:2'))).toStrictEqual([
      'test/a.test.ts:4:2',
      '  unit  test/a.test.ts > t',
      '  Error: boom',
    ]);
  });

  // The closing list as `reportText` in scripts/kit/early-tests.mjs prints it.
  const REAL = [
    '✗ early-tests: 12 real failures',
    ...Array.from({ length: 12 }, (_x, i) => `  test/a.test.ts > t${String(i)}: no`),
  ];
  const REFUSAL = [
    '✗ early-tests: 1 tests expected a refusal and got 501',
    '  test/a.test.ts > guard: expected 501 to be 403',
    '  the guard let the request through, or the handler still has to refuse it: check which',
  ];
  const WAITING = '… early-tests: 2 tests wait for the implementation (501 NOT_IMPLEMENTED)';

  test('ci-log/AC-12: a red early-tests gives its whole closing list before the vitest causes, the waiting tests as a count', () => {
    const lines = vitest(1, ...block('t', 'Error: boom'));
    const list = ['', WAITING, '  test/a.test.ts > w1: 501', '  test/a.test.ts > w2: 501', ...REAL, ...REFUSAL, ''];
    expect(causes(insert(lines, EXIT, ...list))).toStrictEqual([
      WAITING,
      ...REAL,
      ...REFUSAL,
      'test/a.test.ts:4:2',
      '  unit  test/a.test.ts > t',
      '  Error: boom',
    ]);
  });

  test('ci-log/AC-12: a list of early-tests before the last Test Files line is output of a test, not the closing list', () => {
    const inner = block('t', 'Error: boom', '✗ early-tests: 1 real failures', '  inner > t: no');
    expect(causes(insert(vitest(1, ...inner), EXIT, '', ...REFUSAL, '')).slice(0, 4)).toStrictEqual([
      ...REFUSAL,
      'test/a.test.ts:4:2',
    ]);
  });

  // The real output, so that another text in early-tests.mjs is red here too.
  afterAll(removeProjects);
  test('ci-log/AC-12: the real output of early-tests gives its closing list and then the vitest causes', async () => {
    const source = [
      "test('wrong sum', () => expect(1 + 1).toBe(3));",
      "test('guard', () => expect(501, 'NOT_IMPLEMENTED').toBe(403));",
      "test('waits', () => expect(501, 'NOT_IMPLEMENTED').toBe(200));",
    ];
    const dir = project({ 'test/case.int.test.ts': [HEAD, ...source, ''].join('\n') });
    const { output } = await cli(dir, 'int', { env: { EARLY_TESTS: 'all' } });
    const found = causes([...output.split('\n'), EXIT]);
    const at = found.findIndex((line) => line.startsWith('test/case.int.test.ts:'));

    expect(found.slice(0, at), output).toStrictEqual([
      expect.stringMatching(/^… early-tests: 1 tests wait/),
      '✗ early-tests: 1 real failures',
      expect.stringMatching(/^ {2}test\/case\.int\.test\.ts > wrong sum: expected 2 to be 3/),
      '✗ early-tests: 1 tests expected a refusal and got 501',
      expect.stringMatching(/^ {2}test\/case\.int\.test\.ts > guard: /),
      REFUSAL.at(-1),
    ]);
    expect(found.filter((line) => line.startsWith('test/case.int.test.ts:'))).toHaveLength(3);
  }, 90_000);

  test('ci-log/AC-12: the Expected: and Received: lines of a vitest failure are difference lines', () => {
    const lines = vitest(1, ...block('t', 'AssertionError: no', '', 'Expected: "a"', 'Received: "b"'));
    expect(causes(lines)).toStrictEqual([
      'test/a.test.ts:4:2',
      '  unit  test/a.test.ts > t',
      '  AssertionError: no',
      '  Expected: "a"',
      '  Received: "b"',
    ]);
  });

  test('ci-log/AC-12: a Playwright failure without a frame uses the title position, the timeout and the error', () => {
    const lines = [
      '  1) [chromium] › e2e/a.spec.ts:3:1 › t',
      '',
      '    Test timeout of 30000ms exceeded.',
      '',
      '    Error: locator.click: Target page closed',
      '    Expected string: "a"',
      '    Received string: "b"',
      '',
      '  1 failed',
      EXIT,
    ];
    expect(causes(lines)).toStrictEqual([
      'e2e/a.spec.ts:3:1',
      '  t',
      '  Test timeout of 30000ms exceeded.',
      '  Error: locator.click: Target page closed',
      '  Expected string: "a"',
      '  Received string: "b"',
    ]);
  });
});

type Mutation = [name: string, file: string, change: (lines: string[]) => string[]];

const INCOMPLETE: Mutation[] = [
  [
    'fewer FAIL names than the headings report',
    'gate-slow-int',
    (l) => swap(l, 'Failed Tests 5', '⎯⎯⎯⎯ Failed Tests 6 ⎯⎯⎯⎯'),
  ],
  ['a FAIL without a message', 'gate-slow-int', (l) => swap(l, 'Error: add a sample')],
  ['a FAIL without a frame', 'gate-slow-int', (l) => swap(l, 'routes.int.test.ts:368:43')],
  ['an Unhandled Errors heading', 'gate-slow-int', (l) => insert(l, 'Test Files', '⎯⎯ Unhandled Errors ⎯⎯')],
  ['an Unhandled Rejection', 'gate-slow-int', (l) => insert(l, 'Test Files', '⎯⎯ Unhandled Rejection ⎯⎯')],
  ['an Unhandled Error', 'gate-slow-int', (l) => insert(l, 'Test Files', '⎯⎯ Unhandled Error ⎯⎯')],
  [
    'a ✗ skipped in CI: line',
    'gate-slow-int',
    (l) => insert(l, '✗ red: runner', '✗ skipped in CI: test/b.int.test.ts'),
  ],
  [
    'an Unhandled Errors heading next to a complete Playwright failure',
    'gate-slow-e2e',
    (l) => insert(l, '1 failed', '⎯⎯ Unhandled Errors ⎯⎯'),
  ],
  [
    'another check:snapshot failure next to a complete Playwright failure',
    'gate-slow-e2e',
    (l) => insert(l, '1 failed', '✗ check:snapshot: the build in order of arrival fails'),
  ],
  ['a not ok line', 'gate-slow-int', (l) => insert(l, '✗ red: runner', 'not ok 3 - customers_select: owner only')],
  ['✗ red: test-pgtap runner', 'gate-slow-int', (l) => swap(l, '✗ red: runner', '✗ red: test-pgtap runner')],
  ['✗ red: early-runner', 'gate-slow-int', (l) => swap(l, '✗ red: runner', '✗ red: early-runner')],
  [
    'a closing list of early-tests next to an incomplete vitest',
    'gate-slow-int',
    (l) => insert(swap(l, 'Error: add a sample'), '✗ red: runner', '✗ early-tests: 1 real failures', '  a > t: no'),
  ],
  [
    'a Playwright error that is not a part of any test',
    'gate-slow-e2e',
    (l) => insert(l, '1 failed', '  1 error was not a part of any test, see above for details'),
  ],
  ['an interrupted Playwright test', 'gate-slow-e2e', (l) => insert(l, '89 passed', '  1 interrupted')],
  ['fewer Playwright blocks than failed tests', 'gate-slow-e2e', (l) => swap(l, '1 failed', '  2 failed')],
  [
    'a Playwright block without a message',
    'gate-slow-e2e',
    (l) => swap(l, 'Error: expect(locator).toHaveText(expected) failed'),
  ],
  [
    'another check:snapshot failure',
    'gate-slow-snapshot',
    (l) => swap(l, 'generated files differ', '✗ check:snapshot: the build in order of arrival fails'),
  ],
  [
    'a timeout as the ##[error] text',
    'new-resource-typecheck',
    (l) => swap(l, EXIT, '##[error]The action has timed out after 20 minutes.'),
  ],
  [
    'a second ##[error] text next to the exit code',
    'new-resource-typecheck',
    (l) => insert(l, '##[error]', '##[error]The runner has received a shutdown signal.'),
  ],
  [
    'an error TS line of another shape',
    'new-resource-typecheck',
    (l) => insert(l, 'typecheck fails after', "error TS5083: Cannot read file 'tsconfig.json'."),
  ],
];

describe('ci-log/AC-13: incomplete causes keep the excerpt', () => {
  test.each(INCOMPLETE)('ci-log/AC-13: %s gives exactly the excerpt', (_name, file, change) => {
    const lines = change(fixture(file));
    expect(causes(lines)).toStrictEqual(excerptOf(lines));
  });

  test.each([
    ['fewer eslint findings than reported', eslint('✖ 2 problems (2 errors, 0 warnings)')],
    [
      'There are suppressions left',
      eslint('✖ 1 problem (1 error, 0 warnings)', 'There are suppressions left that do not occur anymore.'),
    ],
    [
      'a finding without a rule',
      swap(eslint('✖ 1 problem (1 error, 0 warnings)'), 'x is bad', '  1:1  error  x is bad'),
    ],
    ['red vitest without a Failed heading', [' FAIL  unit  test/a.test.ts > t', ' Test Files  1 failed (1)', EXIT]],
    [
      'a red typecheck without an error TS line',
      [
        'FATAL ERROR: heap out of memory',
        '✗ check:new-resource (checks): typecheck fails after new:resource in the starter',
        EXIT,
      ],
    ],
    ['no red tool', ['something went wrong', EXIT]],
    [
      'a closing list of early-tests that points to a teardown error above it',
      [
        ' Test Files  1 passed (1)',
        'error during close Error: teardown broke',
        '✗ early-tests: 1 real failures',
        '  Vitest ended with exit code 1, see above',
        EXIT,
      ],
    ],
    [
      'a failed teardown next to a red vitest',
      insert(vitest(1, ...block('t', 'Error: boom')), EXIT, 'error during close Error: teardown broke'),
    ],
    ['an early-tests that stopped before vitest', ['before', '✗ early-tests: git diff failed: bad object', EXIT]],
    [
      'an early-tests that stopped next to a red vitest',
      insert(vitest(1, ...block('t', 'Error: boom')), EXIT, '✗ early-tests: the reporter broke'),
    ],
    [
      'fewer lines in the closing list of early-tests than it reports',
      insert(
        vitest(1, ...block('t', 'Error: boom')),
        EXIT,
        '✗ early-tests: 2 real failures',
        '  test/a.test.ts > a name',
        'on two lines: no',
        '  test/a.test.ts > t: no',
      ),
    ],
    ['no ##[error] line', ['something went wrong', ' Test Files  1 failed (1)']],
  ])('ci-log/AC-13: %s gives exactly the excerpt', (_name, lines) => {
    expect(causes(lines)).toStrictEqual(excerptOf(lines));
  });

  test('ci-log/AC-13: ✖ 1 problem with one finding is complete', () => {
    expect(causes(eslint('✖ 1 problem (1 error, 0 warnings)'))).toStrictEqual(['src/a.ts:1:1 x is bad (no-x)']);
  });

  test('ci-log/AC-13: a Parsing error without a rule is complete', () => {
    const text = 'Parsing error: Unexpected token';
    const lines = swap(eslint('✖ 1 problem (1 error, 0 warnings)'), 'x is bad', `  1:1  error  ${text}`);
    expect(causes(lines)).toStrictEqual([`src/a.ts:1:1 ${text}`]);
  });

  test('ci-log/AC-13: Playwright blocks that equal failed plus flaky are complete', () => {
    const one = (k: number): string[] => [
      `  ${String(k)}) [chromium] › e2e/a.spec.ts:${String(k)}:1 › t${String(k)}`,
      '',
      `    Error: boom ${String(k)}`,
      '',
    ];
    expect(causes([...one(1), ...one(2), '  1 failed', '  1 flaky', EXIT])).toStrictEqual([
      'e2e/a.spec.ts:1:1',
      '  t1',
      '  Error: boom 1',
      'e2e/a.spec.ts:2:1',
      '  t2',
      '  Error: boom 2',
    ]);
  });

  test('ci-log/AC-13: a complete segment and one that is not give the causes, … and the excerpt of the other', () => {
    const complete = segment(fixture('new-resource-typecheck'));
    const other = ['boom', '##[error]Process completed with exit code 2.'];
    expect(causes([...complete, ...other])).toStrictEqual([...TSC, '…', ...excerptOf(other)]);
    expect(causes([...other, ...complete])).toStrictEqual([...excerptOf(other), '…', ...TSC]);
  });

  test('ci-log/AC-13: lines after the last ##[error] do not count', () => {
    const lines = [...fixture('new-resource-typecheck'), ' Test Files  1 failed (1)', 'not ok 1 - later'];
    expect(causes(lines)).toStrictEqual(TSC);
  });
});

describe('ci-log/AC-13: incomplete causes in gate:fast', () => {
  test('ci-log/AC-13: a failed teardown next to a red test gives the last lines, … and the excerpt', () => {
    const failed = 'error during close Error: teardown broke';
    const output = [...vitest(1, ...block('t', 'Error: boom')).slice(0, -1), failed];
    const lines = gateFast({ 'test:unit': output });
    expect(causes(lines)).toStrictEqual([
      'red: test:unit',
      'test:unit:',
      ...output.filter((line) => line !== ''),
      '…',
      ...excerptOf(lines),
    ]);
  });

  test('ci-log/AC-13: an incomplete vitest script gives its last 15 lines, … and the excerpt with every FAIL', () => {
    const lines = swap(fixture('gate-fast-unit'), 'Failed Tests 3', '⎯⎯⎯⎯ Failed Tests 4 ⎯⎯⎯⎯');
    const output = lines
      .slice(indexOf(lines, '── test:unit ──') + 1, indexOf(lines, '✗ test:unit ('))
      .map(plain)
      .filter((line) => line.trim() !== '' && !line.startsWith('[ELIFECYCLE]'));
    const excerpt = excerptOf(segment(lines));
    expect(excerpt.filter((line) => /^\s*FAIL\s/.test(line.replace(ANSI, '')))).toHaveLength(3);

    const result = causes(lines);

    expect(result.slice(0, 18).map((line) => line.replace(ANSI, ''))).toStrictEqual([
      'red: test:unit',
      'test:unit:',
      `… (${String(output.length - 15)} lines left out)`,
      ...output.slice(-15),
    ]);
    expect(result.slice(18)).toStrictEqual(['…', ...excerpt]);
  });

  test('ci-log/AC-13: fewer eslint findings than reported gives the lint lines next to check:budget', () => {
    const lines = swap(fixture('gate-fast-lint-budget'), '✖ 2 problems', '✖ 3 problems (3 errors, 0 warnings)');
    const lint = lines
      .slice(indexOf(lines, '── lint ──') + 1, indexOf(lines, '── check:budget ──'))
      .map(plain)
      .filter((line) => line !== '' && !line.startsWith('[ELIFECYCLE]'));

    const result = causes(lines);

    expect(result.slice(0, 2 + lint.length + 1)).toStrictEqual([
      'red: lint, check:budget',
      'lint:',
      ...lint,
      'check:budget:',
    ]);
    const excerpt = excerptOf(segment(lines));
    expect(result.slice(-excerpt.length - 1)).toStrictEqual(['…', ...excerpt]);
  });

  test('ci-log/AC-13: only a script without its own recogniser gives its lines, … and the excerpt', () => {
    const output = ['$ node scripts/kit/ratchet.mjs', '', 'ratchet: casts 3 -> 4'];
    const lines = gateFast({ ratchet: [...output, '[ELIFECYCLE] Command failed with exit code 1.'] });
    expect(causes(lines)).toStrictEqual([
      'red: ratchet',
      'ratchet:',
      '$ node scripts/kit/ratchet.mjs',
      'ratchet: casts 3 -> 4',
      '…',
      ...excerptOf(lines),
    ]);
  });

  test('ci-log/AC-13: another ##[error] text keeps the excerpt next to the causes', () => {
    const lines = insert(fixture('gate-fast-typecheck'), '##[error]', '##[error]The action has timed out.');
    const end = indexOf(lines, 'Process completed with exit code') + 1;
    expect(causes(lines)).toStrictEqual([
      'red: typecheck',
      'typecheck:',
      ...TSC,
      '…',
      ...excerptOf(lines.slice(0, end)),
    ]);
  });

  test('ci-log/AC-13: a red script without its header gives only the excerpt', () => {
    const lines = swap(fixture('gate-fast-typecheck'), '── typecheck ──');
    expect(causes(lines)).toStrictEqual(excerptOf(lines));
  });

  test('ci-log/AC-13: a red script that the result list does not name gives only the excerpt', () => {
    const lines = swap(fixture('gate-fast-typecheck'), '✗ typecheck (');
    expect(causes(lines)).toStrictEqual(excerptOf(lines));
  });

  test('ci-log/AC-13: a red script in the result list that the red line does not name gives only the excerpt', () => {
    const lines = insert(fixture('gate-fast-typecheck'), '✗ typecheck (', '✗ ratchet (2.0 s)');
    expect(causes(lines)).toStrictEqual(excerptOf(lines));
  });
});

describe('ci-log/AC-13: the headings of suites and tests add up', () => {
  const suite = [
    '⎯⎯⎯⎯ Failed Suites 1 ⎯⎯⎯⎯',
    '',
    ' FAIL  unit  test/b.test.ts [ test/b.test.ts ]',
    'Error: cannot load',
    '',
    ' ❯ test/b.test.ts:1:1',
    '',
  ];

  test('ci-log/AC-13: a failed suite next to a failed test gives both causes', () => {
    const lines = [...suite, ...vitest(1, ...block('t', 'Error: boom'))];
    expect(causes(lines)).toStrictEqual([
      'test/b.test.ts:1:1',
      '  unit  test/b.test.ts [ test/b.test.ts ]',
      '  Error: cannot load',
      'test/a.test.ts:4:2',
      '  unit  test/a.test.ts > t',
      '  Error: boom',
    ]);
  });

  test('ci-log/AC-13: fewer names than suites plus tests gives exactly the excerpt', () => {
    const lines = [...suite, ...vitest(2, ...block('t', 'Error: boom'))];
    expect(causes(lines)).toStrictEqual(excerptOf(lines));
  });
});

describe('ci-log/AC-14: limits', () => {
  test('ci-log/AC-14: 12 failing tests with different errors give 10 causes and … (2 more)', () => {
    const numbers = Array.from({ length: 12 }, (_, i) => String(i + 1));
    const lines = vitest(12, ...numbers.flatMap((n) => block(`t${n}`, `Error: boom ${n}`)));
    expect(causes(lines)).toStrictEqual([
      ...numbers
        .slice(0, 10)
        .flatMap((n) => ['test/a.test.ts:4:2', `  unit  test/a.test.ts > t${n}`, `  Error: boom ${n}`]),
      '… (2 more)',
    ]);
  });

  test('ci-log/AC-14: a message of 400 characters is cut at 300 characters with …', () => {
    const message = `Error: ${'x'.repeat(393)}`;
    expect(causes(vitest(1, ...block('t', message)))).toStrictEqual([
      'test/a.test.ts:4:2',
      '  unit  test/a.test.ts > t',
      `${`  ${message}`.slice(0, 300)}…`,
    ]);
  });

  test('ci-log/AC-14: 9 difference lines give 6', () => {
    const items = Array.from({ length: 9 }, (_, i) => `+ item ${String(i + 1)}`);
    const lines = vitest(1, ...block('t', 'AssertionError: no', '', '- Expected', '+ Received', '', ...items));
    expect(causes(lines)).toStrictEqual([
      'test/a.test.ts:4:2',
      '  unit  test/a.test.ts > t',
      '  AssertionError: no',
      ...items.slice(0, 6).map((item) => `  ${item}`),
    ]);
  });

  test('ci-log/AC-14: 7 tests with one shared error give one cause with 5 names and … (2 more tests)', () => {
    const numbers = Array.from({ length: 7 }, (_, i) => String(i + 1));
    const names = numbers.map((n) => ` FAIL  unit  test/a.test.ts > t${n}`);
    const lines = vitest(7, ...names, 'Error: shared', '', ' ❯ test/a.test.ts:4:2', '');
    expect(causes(lines)).toStrictEqual([
      'test/a.test.ts:4:2',
      ...numbers.slice(0, 5).map((n) => `  unit  test/a.test.ts > t${n}`),
      '  … (2 more tests)',
      '  Error: shared',
    ]);
  });

  test('ci-log/AC-14: above 120 lines the first 120 and a count line, with every red script in the first line', () => {
    const scripts = Array.from({ length: 8 }, (_, i) => `check:${'abcdefgh'.charAt(i)}`);
    const output = (name: string): string[] => Array.from({ length: 20 }, (_, i) => `${name} line ${String(i + 1)}`);
    const lines = gateFast(Object.fromEntries(scripts.map((name) => [name, output(name)])));
    const whole = [
      `red: ${scripts.join(', ')}`,
      ...scripts.flatMap((name) => [`${name}:`, '… (5 lines left out)', ...output(name).slice(5)]),
      '…',
      ...excerptOf(lines),
    ];

    const result = causes(lines);

    expect(result).toStrictEqual([...whole.slice(0, 120), `… (${String(whole.length - 120)} lines left out)`]);
  });

  test('ci-log/AC-14: the excerpt keeps its own limit', () => {
    const lines = Array.from({ length: 600 }, (_, i) => (i % 40 === 20 ? EXIT : `line ${String(i)}`));
    expect(excerptOf(lines)).toHaveLength(121);
    expect(causes(lines)).toStrictEqual(excerptOf(lines));
  });
});

const REPO = 'owner/repo';
const SHA = 'a'.repeat(40);
const OLD = 'b'.repeat(40);
const PR = {
  number: 12,
  state: 'open',
  merged: false,
  base: { ref: 'main', repo: { full_name: REPO } },
  head: { ref: 'feat/x', sha: SHA, repo: { full_name: REPO } },
};
const PULL = `repos/${REPO}/pulls/12`;
const runsOf = (sha: string): string => `repos/${REPO}/actions/runs?head_sha=${sha}&per_page=100`;
const run = (id: number, conclusion: string) => ({ id, name: 'ci', status: 'completed', conclusion });

/** A fake `Api` over `answers` that records every requested endpoint. */
function fakeApi(answers: Readonly<Record<string, unknown>>, log: string) {
  const asked: string[] = [];
  return {
    asked,
    json: (endpoint: string): unknown => {
      asked.push(endpoint);
      return answers[endpoint];
    },
    tekst: (endpoint: string): string => {
      asked.push(endpoint);
      return log;
    },
  };
}

describe('ci-log/AC-15: pr:log prints the cause', () => {
  test('ci-log/AC-15: a red job with a complete cause prints that cause under the job', () => {
    const answers = {
      [PULL]: PR,
      [runsOf(SHA)]: { workflow_runs: [run(1, 'failure')] },
      [`repos/${REPO}/actions/runs/1/jobs?per_page=100`]: {
        jobs: [{ id: 11, name: 'check:new-resource', conclusion: 'failure' }],
      },
    };
    const api = fakeApi(answers, fixture('new-resource-typecheck').join('\n'));
    expect(leesPr(api, { repository: REPO, nummer: 12 })).toBe(
      [`PR #12 · ${SHA}`, '', '## ci / check:new-resource (failure)', ...TSC].join('\n'),
    );
  });

  test.each(['failure', 'cancelled'])(
    'ci-log/AC-15: a %s run on an older commit is not asked for when the head has no red run',
    (conclusion) => {
      const answers = {
        [PULL]: PR,
        [runsOf(SHA)]: { workflow_runs: [run(2, 'success')] },
        [runsOf(OLD)]: { workflow_runs: [run(1, conclusion)] },
      };
      const api = fakeApi(answers, '');
      expect(leesPr(api, { repository: REPO, nummer: 12 })).toBe(`PR #12 · ${SHA}\nNo red jobs on ${SHA}.`);
      expect(api.asked).toStrictEqual([PULL, runsOf(SHA)]);
    },
  );
});
