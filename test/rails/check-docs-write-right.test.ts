import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { docsViolations, globsOverlap } from '../../scripts/kit/check-docs.mjs';
import { rowsFor } from './path-table-kit.ts';

// WS-02: check-docs reports when the `writeAccess` of a role overlaps with a gate path (.claude/gates.json). Exceptions:
// architect → docs/adr/** and tester → test paths (and developer, which has `**` by definition). Assumption: the
// violation has a key that contains "writeAccess", and a message with the role name.
const GATES = ['docs/framework.md', 'docs/adr/**', 'scripts/**', 'test/**'];
const OWNERS = '/docs/framework.md @e\n/docs/adr/ @e\n/scripts/ @e\n/test/ @e\n';
const SETTINGS = JSON.stringify({
  permissions: { ask: ['Edit(docs/framework.md)', 'Edit(docs/adr/**)', 'Edit(scripts/**)'] },
});

type GatesJson = { gates: string[]; testPaths: string[]; writeAccess: Record<string, string[]> };

function repo(writeAccess: Record<string, string[]>): string {
  return repoWith({ gates: GATES, testPaths: ['test/**'], writeAccess });
}

function repoWith(gatesJson: GatesJson | string): string {
  const root = mkdtempSync(path.join(tmpdir(), 'check-docs-schrijfrecht-'));
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ scripts: {} }),
    '.github/CODEOWNERS': OWNERS,
    '.claude/settings.json': SETTINGS,
    '.claude/gates.json':
      typeof gatesJson === 'string'
        ? gatesJson
        : JSON.stringify({
            jsonGates: {},
            paths: rowsFor(gatesJson.gates),
            testPaths: gatesJson.testPaths,
            writeAccess: { reviewer: [], developer: ['**'], ...gatesJson.writeAccess },
          }),
  };
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  return root;
}

async function overlaps(writeAccess: Record<string, string[]>) {
  return writeRightOr(repo(writeAccess));
}

async function writeRightOr(root: string) {
  return (await docsViolations(root)).filter((violation) => violation.key.includes('writeAccess'));
}

test('reviewer: ["docs/**"] overlaps with gate paths → violation, with the role in the message', async () => {
  const found = await overlaps({ reviewer: ['docs/**'] });

  expect(found.length).toBeGreaterThan(0);
  expect(found.every((violation) => violation.message.includes('reviewer'))).toBe(true);
});

test('an explicit list of documents that are no gate → no violation', async () => {
  const reviewer = [
    'docs/reviews/**',
    'docs/operations/**',
    'docs/README.md',
    'docs/golden-path.md',
    'README.md',
    'CHANGELOG.md',
  ];

  expect(await overlaps({ reviewer })).toStrictEqual([]);
});

test('exceptions: architect → docs/adr/** and tester → testPaths give no violation', async () => {
  const found = await overlaps({ architect: ['docs/adr/**'], tester: ['test/**'] });

  expect(found).toStrictEqual([]);
});

test('another role on docs/adr/** or the tester on a gate outside the test paths → violation', async () => {
  const reviewerOnAdr = await overlaps({ reviewer: ['docs/adr/**'] });
  const testerOnScripts = await overlaps({ tester: ['test/**', 'scripts/**'] });

  expect([reviewerOnAdr.length > 0, testerOnScripts.length > 0]).toStrictEqual([true, true]);
});

// Follow-up point 2: only file-name gates (`**/*.test.*`) from test paths fall outside check 5; directory gates count.
const REAL_GATES = ['docs/specs/**', 'docs/adr/**', 'scripts/**', '**/*.test.*', '**/*.spec.*', 'e2e/**', 'test/**'];
const REAL_TEST_PATHS = ['**/*.test.*', '**/*.spec.*', 'e2e/**', 'test/**'];
const withRealGates = (writeAccess: Record<string, string[]>) =>
  writeRightOr(repoWith({ gates: REAL_GATES, testPaths: REAL_TEST_PATHS, writeAccess }));

test.each([['test/**'], ['e2e/**']])(
  'reviewer with %s → violation (directory gate from testPaths counts)',
  async (glob) => {
    const found = await withRealGates({ reviewer: [glob] });

    expect(found.map((violation) => violation.key)).toStrictEqual([`docs:writeAccess:reviewer:${glob}:${glob}`]);
  },
);

test('an invented role is red by its name', async () => {
  const gatesJson = { gates: REAL_GATES, testPaths: REAL_TEST_PATHS, writeAccess: { invented: ['test/**'] } };

  expect(await docsViolations(repoWith(gatesJson))).toContainEqual({
    key: 'docs:paths:form',
    message: '.claude/gates.json: unknown value "invented" for "writeAccess"',
  });
});

test('tester with test/** and e2e/** → no violation (testPaths exception)', async () => {
  expect(await withRealGates({ tester: ['test/**', 'e2e/**'] })).toStrictEqual([]);
});

// REGRESSION (may already pass): docs/reviews/** against gate **/*.test.* is the reason for the exception.
test('reviewer with docs/reviews/** against gate **/*.test.* → no violation', async () => {
  expect(await withRealGates({ reviewer: ['docs/reviews/**'] })).toStrictEqual([]);
});

// COVERAGE (may already pass).
test('architect with docs/specs/** and docs/adr/** → no violation', async () => {
  expect(await withRealGates({ architect: ['docs/specs/**', 'docs/adr/**'] })).toStrictEqual([]);
});

test('architect with scripts/** → a violation indeed', async () => {
  const found = await withRealGates({ architect: ['docs/specs/**', 'scripts/**'] });

  expect(found.map((violation) => violation.key)).toStrictEqual(['docs:writeAccess:architect:scripts/**:scripts/**']);
});

test.each([
  ['docs/**', 'docs/framework.md', true],
  ['*.md', 'docs/x.md', false],
  ['**/*.test.*', 'docs/reviews/**', true],
  ['docs/adr/**', 'docs/specs/**', false],
  ['test/**', 'test/rails/fixtures/**', true],
  ['src/*.ts', 'src/a/b.ts', false],
])('globsOverlap(%s, %s) → %s', (left, right, expected) => {
  expect(globsOverlap(left, right)).toBe(expected);
});

test('the real .claude/gates.json gives 0 writeAccess violations (regression)', async () => {
  const found = await writeRightOr(repoWith(readFileSync('.claude/gates.json', 'utf8')));

  expect(found).toStrictEqual([]);
});
