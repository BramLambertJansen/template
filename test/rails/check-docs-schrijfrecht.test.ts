import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { docsViolations, globsOverlap } from '../../scripts/kit/check-docs.mjs';

// WS-02: check-docs reports when the `schrijfrecht` of a role overlaps with `gates` (.claude/gates.json). Exceptions:
// architect → docs/adr/** and tester → test paths (and developer, which has `**` by definition). Assumption: the
// violation has a key that contains "schrijfrecht", and a message with the role name.
const GATES = ['docs/framework.md', 'docs/adr/**', 'scripts/**', 'test/**'];
const OWNERS = '/docs/framework.md @e\n/docs/adr/ @e\n/scripts/ @e\n/test/ @e\n';
const SETTINGS = JSON.stringify({
  permissions: { ask: ['Edit(docs/framework.md)', 'Edit(docs/adr/**)', 'Edit(scripts/**)'] },
});

type GatesJson = { gates: string[]; testpaden: string[]; schrijfrecht: Record<string, string[]> };

function repo(schrijfrecht: Record<string, string[]>): string {
  return repoWith({ gates: GATES, testpaden: ['test/**'], schrijfrecht });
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
            ...gatesJson,
            schrijfrecht: { reviewer: [], developer: ['**'], ...gatesJson.schrijfrecht },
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

async function overlaps(schrijfrecht: Record<string, string[]>) {
  return schrijfrechtOf(repo(schrijfrecht));
}

async function schrijfrechtOf(root: string) {
  return (await docsViolations(root)).filter((violation) => violation.key.includes('schrijfrecht'));
}

test('docs: ["docs/**"] overlaps with gate paths → violation, with the role in the message', async () => {
  const found = await overlaps({ docs: ['docs/**'] });

  expect(found.length).toBeGreaterThan(0);
  expect(found.every((violation) => violation.message.includes('docs'))).toBe(true);
});

test('the new explicit docs list → no violation', async () => {
  const docs = [
    'docs/reviews/**',
    'docs/operations/**',
    'docs/README.md',
    'docs/gouden-pad.md',
    'README.md',
    'CHANGELOG.md',
  ];

  expect(await overlaps({ docs })).toStrictEqual([]);
});

test('exceptions: architect → docs/adr/** and tester → testpaden give no violation', async () => {
  const found = await overlaps({ architect: ['docs/adr/**'], tester: ['test/**'] });

  expect(found).toStrictEqual([]);
});

test('another role on docs/adr/** or the tester on a gate outside the test paths → violation', async () => {
  const docsOnAdr = await overlaps({ docs: ['docs/adr/**'] });
  const testerOnScripts = await overlaps({ tester: ['test/**', 'scripts/**'] });

  expect([docsOnAdr.length > 0, testerOnScripts.length > 0]).toStrictEqual([true, true]);
});

// Follow-up point 2: only file-name gates (`**/*.test.*`) from test paths fall outside check 5; directory gates count.
const REAL_GATES = ['docs/specs/**', 'docs/adr/**', 'scripts/**', '**/*.test.*', '**/*.spec.*', 'e2e/**', 'test/**'];
const REAL_TESTPADEN = ['**/*.test.*', '**/*.spec.*', 'e2e/**', 'test/**'];
const withRealGates = (schrijfrecht: Record<string, string[]>) =>
  schrijfrechtOf(repoWith({ gates: REAL_GATES, testpaden: REAL_TESTPADEN, schrijfrecht }));

test.each([['test/**'], ['e2e/**']])(
  'docs (or an invented role) with %s → violation (directory gate from testpaden counts)',
  async (glob) => {
    const found = await withRealGates({ docs: [glob], verzonnen: [glob] });

    expect(found.map((violation) => violation.message).join('\n')).toMatch(/docs[\s\S]*verzonnen|verzonnen[\s\S]*docs/);
    expect(found.length).toBeGreaterThanOrEqual(2);
  },
);

test('tester with test/** and e2e/** → no violation (testpaden exception)', async () => {
  expect(await withRealGates({ tester: ['test/**', 'e2e/**'] })).toStrictEqual([]);
});

// REGRESSION (may already pass): docs/reviews/** against gate **/*.test.* is the reason for the exception.
test('docs with docs/reviews/** against gate **/*.test.* → no violation', async () => {
  expect(await withRealGates({ docs: ['docs/reviews/**'] })).toStrictEqual([]);
});

// COVERAGE (may already pass).
test('architect with docs/specs/** and docs/adr/** → no violation', async () => {
  expect(await withRealGates({ architect: ['docs/specs/**', 'docs/adr/**'] })).toStrictEqual([]);
});

test('architect with scripts/** → a violation indeed', async () => {
  const found = await withRealGates({ architect: ['docs/specs/**', 'scripts/**'] });

  expect(found.map((violation) => violation.key)).toStrictEqual(['docs:schrijfrecht:architect:scripts/**:scripts/**']);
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

test('the real .claude/gates.json gives 0 schrijfrecht violations (regression)', async () => {
  const found = await schrijfrechtOf(repoWith(readFileSync('.claude/gates.json', 'utf8')));

  expect(found).toStrictEqual([]);
});
