import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { acCoverage } from '../../rails/hooks/lib/ac-coverage.mjs';
import { worktreeTree } from '../../scripts/kit/ac-coverage.mjs';
import { docsShrink } from '../../scripts/kit/check-docs.mjs';

// check-docs rule 6 (ADR 0104, spec gebouwd-zonder-nummer): AC coverage. An AC is built if a test file (`*.test.*`,
// `*.spec.*`, `db/tests/**`, `e2e/**`, `test/**`) names `<specnaam>/AC-n` or `<namespace>/AC-n` as a whole word. The
// check is a ratchet against the merge base with origin/main in `docsShrink`: an AC that was built on the base and no
// longer is, is red (key `docs:ac:<spec>:<AC-n>`). A bare `AC-n`, even with the spec name or namespace in the same file
// or on the same line, does not cover. Spec name `mijn-spec`, namespace `mijn`: different on purpose.
// Each case: the base (origin/main) has the spec `goedgekeurd` with a test that names `mijn/AC-1`; the worktree
// replaces that test with the content of the case.
const dirs: string[] = [];
beforeEach(() => {
  vi.stubEnv('GITHUB_ACTIONS', 'false');
});
afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function spec(status: string, name = 'mijn-spec', namespace = 'mijn'): string {
  return [
    '---',
    `status: ${status}`,
    `namespace: ${namespace}`,
    '---',
    '',
    `# ${name}`,
    '',
    '## Hergebruik en UX',
    '',
    'No new UI.',
    '',
    '## Acceptatiecriteria',
    '',
    `- **${namespace}/AC-1** — Given something, then this.`,
    '',
  ].join('\n');
}

function git(cwd: string, ...args: string[]) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
  expect(r.status, r.stderr).toBe(0);
}

function write(root: string, files: Record<string, string | null>) {
  for (const [file, content] of Object.entries(files)) {
    if (content === null) {
      rmSync(path.join(root, file), { force: true });
      continue;
    }
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
}

const SPEC = 'docs/specs/mijn-spec.md';
const BASE_TEST = 'test/basis.test.ts';
const COVERS = "test('mijn/AC-1: does something', () => {});\n";

/** Base: spec and a covering test on origin/main; head: `head` in the worktree, tracked. Returns the docsShrink keys. */
async function shrinkKeys(status: string, head: Record<string, string | null>): Promise<string[]> {
  const root = mkdtempSync(path.join(tmpdir(), 'check-docs-ac-'));
  dirs.push(root);
  write(root, { 'package.json': JSON.stringify({ scripts: {} }), [SPEC]: spec(status), [BASE_TEST]: COVERS });
  git(root, 'init', '-q');
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'base');
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  write(root, { [BASE_TEST]: null, ...head });
  git(root, 'add', '-A');
  const violations = await docsShrink(root);
  return violations.map((violation) => violation.key).filter((key) => key.startsWith('docs:ac:'));
}

/** The AC loss against the merge base for an approved spec whose test has been replaced by `head`. */
const acKeys = (head: Record<string, string | null>) => shrinkKeys('goedgekeurd', head);

test('an approved spec whose only test disappears: violation docs:ac:<spec>:<AC-n> (strict channel)', async () => {
  expect(await acKeys({})).toStrictEqual(['docs:ac:mijn-spec:AC-1']);
});

test.each([
  ['unit', 'src/a/a.test.ts'],
  ['spec', 'e2e/a.spec.ts'],
  ['test/', 'test/api/a.int.test.ts'],
  ['db/tests', 'db/tests/a.sql'],
])('covered by <namespace>/AC-n in a test file (%s): no violation', async (_kind, file) => {
  expect(await acKeys({ [file]: COVERS })).toStrictEqual([]);
});

test('covered by <spec name>/AC-n (beside <namespace>/AC-n): no violation', async () => {
  expect(await acKeys({ 'src/a/a.test.ts': "test('mijn-spec/AC-1: does something', () => {});\n" })).toStrictEqual([]);
});

test.each([
  ['spec name on an earlier line', "// mijn-spec\ntest('AC-1: does something', () => {});\n"],
  ['namespace on an earlier line', "// spec mijn\ntest('AC-1: does something', () => {});\n"],
  ['spec name on the same line', "test('mijn-spec: AC-1 does something', () => {});\n"],
  ['namespace on the same line', "test('mijn AC-1 does something', () => {});\n"],
])('a bare AC id with the %s in the same file does not cover: violation', async (_kind, content) => {
  expect(await acKeys({ 'src/a/a.test.ts': content })).toStrictEqual(['docs:ac:mijn-spec:AC-1']);
});

test('the AC id in a test that names another spec: violation', async () => {
  const keys = await acKeys({
    'src/a/a.test.ts': "// andere-spec and andere\ntest('AC-1: does something else', () => {});\n",
    'test/b.test.ts': "test('andere/AC-1: something more', () => {});\n",
  });

  expect(keys).toStrictEqual(['docs:ac:mijn-spec:AC-1']);
});

test('the AC id and the spec name in different files do not cover', async () => {
  const keys = await acKeys({
    'src/a/a.test.ts': "test('AC-1: does something', () => {});\n",
    'src/b/b.test.ts': "// mijn-spec\ntest('does something', () => {});\n",
  });

  expect(keys).toStrictEqual(['docs:ac:mijn-spec:AC-1']);
});

// Only a `goedgekeurde` spec has a state; `voorstel` and `vervallen` are not checked, not even on a loss.
test.each(['voorstel', 'vervallen'])('a spec with status %s is not checked, not even on a loss', async (status) => {
  expect(await shrinkKeys(status, {})).toStrictEqual([]);
});

test('an AC that was not built on the base and still is not, is no loss', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'check-docs-ac-'));
  dirs.push(root);
  write(root, { 'package.json': JSON.stringify({ scripts: {} }), [SPEC]: spec('goedgekeurd') });
  git(root, 'init', '-q');
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'base');
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');

  expect((await docsShrink(root)).filter((violation) => violation.key.startsWith('docs:ac:'))).toStrictEqual([]);
});

test.each([
  ['<namespace>/AC-10', "test('mijn/AC-10: something', () => {});\n"],
  ['<spec name>/AC-10', "test('mijn-spec/AC-10: something', () => {});\n"],
  ['AC-1 as a part of a word (XAC-1, AC-1a)', "// mijn-spec\ntest('XAC-1 and AC-1a', () => {});\n"],
])('another AC id does not count as coverage of AC-1: %s', async (_kind, content) => {
  expect(await acKeys({ 'src/a/a.test.ts': content })).toStrictEqual(['docs:ac:mijn-spec:AC-1']);
});

test('a file outside the test paths does not cover', async () => {
  const keys = await acKeys({ 'src/a/a.ts': '// mijn/AC-1 and mijn-spec AC-1\n' });

  expect(keys).toStrictEqual(['docs:ac:mijn-spec:AC-1']);
});

test('a cross-reference to an AC of another spec in the spec itself is no AC of its own', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'check-docs-ac-'));
  dirs.push(root);
  const text = spec('goedgekeurd').replace(
    'Given something, then this.',
    'Given something, then this; see also accounts/AC-42.',
  );
  write(root, { 'package.json': JSON.stringify({ scripts: {} }), [SPEC]: text, 'src/a/a.test.ts': COVERS });
  git(root, 'init', '-q');
  git(root, 'add', '-A');

  const coverage = acCoverage(worktreeTree(root)).get(SPEC);

  expect(coverage?.living).toStrictEqual(['AC-1']);
  expect(coverage?.stand).toBe('gebouwd');
});
