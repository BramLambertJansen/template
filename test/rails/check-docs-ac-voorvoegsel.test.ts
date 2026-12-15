import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { docsKrimp } from '../../scripts/kit/check-docs.mjs';

// check-docs rule 6 (AC coverage, ADR 0104), addition to test/rails/check-docs-ac.test.ts: `<namespace>/AC-n` covers
// only as a whole word. If a `/` or `.` comes before the name (`andere/mijn/AC-1`, `x.mijn/AC-1`), it is another word
// and does not cover. Spec name `mijn-spec`, namespace `mijn`.
// Rule 6 is a ratchet against the merge base (ADR 0104): the loss of a built AC is in `docsKrimp`.
const dirs: string[] = [];
beforeEach(() => {
  vi.stubEnv('GITHUB_ACTIONS', 'false');
});
afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
  expect(r.status, r.stderr).toBe(0);
}

const SPEC = 'docs/specs/mijn-spec.md';
const SPEC_TEKST = [
  '---',
  'status: goedgekeurd',
  'namespace: mijn',
  '---',
  '',
  '# mijn-spec',
  '',
  '## Hergebruik en UX',
  '',
  'No new UI.',
  '',
  '## Acceptatiecriteria',
  '',
  '- **mijn/AC-1** — Given something, then this.',
  '',
].join('\n');

async function acKeys(testtekst: string): Promise<string[]> {
  const root = mkdtempSync(path.join(tmpdir(), 'check-docs-ac-voorvoegsel-'));
  dirs.push(root);
  const schrijf = (files: Record<string, string>) => {
    for (const [file, content] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      writeFileSync(path.join(root, file), content);
    }
  };
  // Base (origin/main): the spec is approved and `mijn/AC-1` is built; the worktree replaces that test with
  // `testtekst`.
  schrijf({
    'package.json': JSON.stringify({ scripts: {} }),
    [SPEC]: SPEC_TEKST,
    'test/basis.test.ts': '// mijn/AC-1\n',
  });
  git(root, 'init', '-q');
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'base');
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  rmSync(path.join(root, 'test/basis.test.ts'));
  schrijf({ 'src/a/a.test.ts': testtekst });
  git(root, 'add', '-A');
  const violations = await docsKrimp(root);
  return violations.map((violation) => violation.key).filter((key) => key.startsWith('docs:ac:'));
}

test.each([
  ['a longer prefix (andere/mijn/AC-1)', "test('andere/mijn/AC-1: something', () => {});\n"],
  ['a name with a dot before it (x.mijn/AC-1)', "test('x.mijn/AC-1: something', () => {});\n"],
  ['a spec name with a dot before it (x.mijn-spec/AC-1)', "test('x.mijn-spec/AC-1: something', () => {});\n"],
])('<name>/AC-n as the tail of another word does not cover: %s', async (_soort, testtekst) => {
  expect(await acKeys(testtekst)).toStrictEqual(['docs:ac:mijn-spec:AC-1']);
});

test.each([
  ['at the start of the test name', "test('mijn/AC-1: something', () => {});\n"],
  ['after a space', "test('something (mijn/AC-1)', () => {});\n"],
  ['in a comment', '// mijn-spec/AC-1\n'],
])('control: <name>/AC-n as a whole word does cover (%s)', async (_soort, testtekst) => {
  expect(await acKeys(testtekst)).toStrictEqual([]);
});
