import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { docsShrink } from '../../scripts/kit/check-docs.mjs';

// Lesson #1171: a strict check that compares with the base read a failed git call as "no change". Each case is a real
// repo in which one object of the base is deleted, so exactly the read under test fails. HEAD is one commit after
// origin/main, so the comparison base itself stays readable (no `docs:normen:geen-basis`).
const FRAGMENTS = 'docs/template-changelog.d';
const CHANGELOG = 'docs/template-changelog.md';
const RULEBOOK = 'docs/framework.md';
const RELEASED = '# Changelog\n\n## [0.1.0] - 2026-11-15\n\n### Added\n\n- first feature\n';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function git(root: string, ...args: string[]): string {
  const run = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], {
    cwd: root,
    encoding: 'utf8',
  });
  expect(run.status, run.stderr).toBe(0);
  return run.stdout.trim();
}

/** Writes the files; `null` removes one. */
function write(root: string, files: Record<string, string | null>): void {
  for (const [name, content] of Object.entries(files)) {
    if (content === null) {
      rmSync(path.join(root, name));
      continue;
    }
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    writeFileSync(path.join(root, name), content);
  }
}

/** `base` committed as origin/main, then `head` committed on top. */
function repo(base: Record<string, string>, head: Record<string, string | null>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'git-reads-basis-'));
  dirs.push(root);
  git(root, 'init', '-q');
  write(root, base);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'base');
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  write(root, head);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'head');
  return root;
}

/** Deletes the loose object of `spec` (a path on origin/main). */
function lose(root: string, spec: string): void {
  const id = git(root, 'rev-parse', `origin/main:${spec}`);
  rmSync(path.join(root, '.git/objects', id.slice(0, 2), id.slice(2)));
}

async function found(root: string, prefix: string) {
  const all = await docsShrink(root);
  expect(all.map(({ key }) => key)).not.toContain('docs:normen:geen-basis');
  return all.filter(({ key }) => key.startsWith(prefix));
}

/** Exactly one violation `key` whose message names the git call and passes on what git said. */
async function unreadable(root: string, key: string, call: string): Promise<void> {
  const violations = await found(root, key.slice(0, key.lastIndexOf(':') + 1));
  expect(violations.map((violation) => violation.key)).toStrictEqual([key]);
  expect(violations[0]?.message).toContain(call);
  expect(violations[0]?.message).toMatch(/fatal|error/);
}

describe('a failed git read of the base is a violation, not "no change"', () => {
  test('fragment retention: git diff fails on a lost tree of the base', async () => {
    const root = repo({ [`${FRAGMENTS}/x.md`]: 'old\n' }, { [`${FRAGMENTS}/x.md`]: 'overwritten\n' });
    lose(root, FRAGMENTS);

    await unreadable(root, 'docs:fragment-behoud:unreadable-base', 'git diff ');
  });

  test('changelog retention: git show fails on a lost blob of the base', async () => {
    const root = repo({ [CHANGELOG]: RELEASED }, { [CHANGELOG]: RELEASED.replace('first', 'changed') });
    lose(root, CHANGELOG);

    await unreadable(root, 'docs:changelog-behoud:unreadable-base', 'git show ');
  });

  test('changelog retention: git ls-tree fails on a lost tree of the base', async () => {
    const root = repo({ [CHANGELOG]: RELEASED }, { [CHANGELOG]: RELEASED.replace('first', 'changed') });
    lose(root, 'docs');

    await unreadable(root, 'docs:changelog-behoud:unreadable-base', 'git ls-tree ');
  });

  test('shrink check: git show fails on a lost rulebook of the base', async () => {
    const root = repo({ [RULEBOOK]: '# Rules\n' }, { [RULEBOOK]: '# Fewer rules\n' });
    lose(root, RULEBOOK);
    const violations = await found(root, 'docs:normen:unreadable-base');

    expect(violations.map(({ key }) => key)).toStrictEqual(['docs:normen:unreadable-base']);
    expect(violations[0]?.message).toContain('git show ');
  });

  test('shrink check: git ls-tree fails on a lost tree of the base', async () => {
    const root = repo({ 'docs/dod.md': 'done\n' }, { 'docs/dod.md': 'less\n' });
    lose(root, 'docs');
    const violations = await found(root, 'docs:normen:unreadable-base');

    expect(violations.map(({ key }) => key)).toStrictEqual(['docs:normen:unreadable-base']);
    expect(violations[0]?.message).toContain('git ls-tree ');
  });

  // `git ls-tree -l` exits 0 here and prints `BAD` as the size, which would drop the document from the comparison.
  test('shrink check: the size of a binding document of the base cannot be read', async () => {
    const root = repo({ 'docs/dod.md': 'done\n'.repeat(500) }, { 'docs/dod.md': 'less\n' });
    lose(root, 'docs/dod.md');

    const violations = await found(root, 'docs:normen:unreadable-base');

    expect(violations.map(({ key }) => key)).toStrictEqual(['docs:normen:unreadable-base']);
    expect(violations[0]?.message).toMatch(/git ls-tree .*no size for docs\/dod\.md/);
  });

  test('shrink check: git show fails on a lost list of dropped norms of the base', async () => {
    const list = 'docs/normen-vervallen.md';
    const root = repo({ [list]: '# Dropped\n' }, { [list]: '# Dropped norms\n' });
    lose(root, list);
    const violations = await found(root, 'docs:normen:unreadable-base');

    expect(violations.map(({ key }) => key)).toStrictEqual(['docs:normen:unreadable-base']);
    expect(violations[0]?.message).toMatch(/git show \S+:docs\/normen-vervallen\.md failed/);
  });

  // `docs` stays readable, so only the size listing fails.
  test('shrink check: git ls-tree -r -l fails on a lost tree of the rules', async () => {
    const root = repo({ '.claude/rules/api.md': 'rules\n' }, { '.claude/rules/api.md': 'less\n' });
    lose(root, '.claude/rules');
    const violations = await found(root, 'docs:normen:unreadable-base');

    expect(violations.map(({ key }) => key)).toStrictEqual(['docs:normen:unreadable-base']);
    expect(violations[0]?.message).toContain('git ls-tree -r -l ');
  });

  // Without the rename map a renamed spec counts as deleted, and a deleted spec lets go of its built ACs.
  test('AC coverage: git diff -M fails, so a renamed spec would lose its AC unseen', async () => {
    const ac = '- **xn/AC-1** — Given something, then something.\n';
    const spec = `---\nstatus: goedgekeurd\nnamespace: xn\n---\n\n# X\n\n## Acceptatiecriteria\n\n${ac}`;
    const root = repo(
      { 'docs/template/specs/x.md': spec, 'test/x.test.ts': "test('xn/AC-1: works', () => {});\n", 'data.txt': 'd\n' },
      {
        'docs/template/specs/x.md': null,
        'docs/template/specs/y.md': `${spec}\nMore.\n`,
        'test/x.test.ts': 'export {};\n',
        'data.txt': null,
      },
    );
    expect((await found(root, 'docs:ac:')).map(({ key }) => key)).toStrictEqual(['docs:ac:y:AC-1']);
    lose(root, 'data.txt');

    await unreadable(root, 'docs:ac:basis-onleesbaar', 'git diff ');
  });
});

describe('a file that is not on the base is no read failure', () => {
  test('changelog and rulebook added after the base: nothing', async () => {
    const root = repo({ 'docs/other.md': 'a\n' }, { [CHANGELOG]: RELEASED, [RULEBOOK]: '# Rules\n' });

    expect(await found(root, 'docs:changelog-behoud:')).toStrictEqual([]);
    expect(await found(root, 'docs:normen:unreadable-base')).toStrictEqual([]);
  });
});
