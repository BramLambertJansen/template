import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { docsShrink } from '../../scripts/kit/check-docs.mjs';

// Lesson #877: a PR on a reused branch name overwrote a changelog fragment that was already on main and not yet
// released. A changed fragment (status M against the merge base with origin/main) is a blocking finding.
const MAP = 'docs/template-changelog.d';
const KEY = 'docs:fragment-retention:';
const fragment = (text: string) => `---\nkind: fix\n---\n\n- ${text}\n\n### When updating\n\n- nothing\n`;

const dirs: string[] = [];
afterEach(() => {
  for (const map of dirs.splice(0)) rmSync(map, { recursive: true, force: true });
});

function git(root: string, ...args: string[]): void {
  const out = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], {
    cwd: root,
  });
  expect(out.status, out.stderr.toString()).toBe(0);
}

function write(root: string, name: string, content: string): void {
  mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
  writeFileSync(path.join(root, name), content);
}

/** Fixture repo with a base commit that is origin/main; after that the test can make changes. */
function repo(files: Record<string, string>, withOrigin = true): string {
  const root = mkdtempSync(path.join(tmpdir(), 'fragment-behoud-'));
  dirs.push(root);
  git(root, 'init', '-q');
  for (const [name, content] of Object.entries(files)) write(root, name, content);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'base');
  if (withOrigin) git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return root;
}

function commit(root: string): void {
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'change');
}

async function preservation(root: string) {
  const all = await docsShrink(root);
  return all.filter(({ key }) => key.startsWith(KEY));
}

describe('docs:fragment-retention: a changed fragment is a violation', () => {
  test('committed change (M) against the merge base: key with the file name', async () => {
    const root = repo({ [`${MAP}/x.md`]: fragment('old') });
    write(root, `${MAP}/x.md`, fragment('overwritten'));
    commit(root);

    expect((await preservation(root)).map(({ key }) => key)).toStrictEqual([`${KEY}x.md`]);
  });

  test('an uncommitted change in the worktree counts too', async () => {
    const root = repo({ [`${MAP}/x.md`]: fragment('old') });
    write(root, `${MAP}/x.md`, fragment('overwritten'));

    expect((await preservation(root)).map(({ key }) => key)).toStrictEqual([`${KEY}x.md`]);
  });

  test('the message names the path and the way out: a new fragment with suffix -2', async () => {
    const root = repo({ [`${MAP}/x.md`]: fragment('old') });
    write(root, `${MAP}/x.md`, fragment('overwritten'));
    const message = (await preservation(root)).map(({ message }) => message).join('\n');

    expect(message).toContain(`${MAP}/x.md`);
    expect(message).toMatch(/new fragment/);
    expect(message).toContain('-2');
  });

  test('two changed fragments each give their own key', async () => {
    const root = repo({ [`${MAP}/a.md`]: fragment('a'), [`${MAP}/b.md`]: fragment('b') });
    write(root, `${MAP}/a.md`, fragment('a2'));
    write(root, `${MAP}/b.md`, fragment('b2'));

    expect((await preservation(root)).map(({ key }) => key).sort()).toStrictEqual([`${KEY}a.md`, `${KEY}b.md`]);
  });
});

describe('docs:fragment-retention: no violation', () => {
  test('a new fragment (A)', async () => {
    const root = repo({ [`${MAP}/x.md`]: fragment('old') });
    write(root, `${MAP}/x-2.md`, fragment('new'));
    commit(root);

    expect((await preservation(root)).map(({ key }) => key)).toStrictEqual([]);
  });

  test('a deleted fragment (D): template:release deletes them', async () => {
    const root = repo({ [`${MAP}/x.md`]: fragment('old') });
    rmSync(path.join(root, MAP, 'x.md'));
    commit(root);

    expect((await preservation(root)).map(({ key }) => key)).toStrictEqual([]);
  });

  test('a changed README.md in the fragment folder', async () => {
    const root = repo({ [`${MAP}/README.md`]: '# Fragments\n' });
    write(root, `${MAP}/README.md`, '# Fragments\n\nmore explanation\n');

    expect((await preservation(root)).map(({ key }) => key)).toStrictEqual([]);
  });

  test('a changed file outside the fragment folder', async () => {
    const root = repo({ 'docs/ander.md': 'a\n' });
    write(root, 'docs/ander.md', 'b\n');

    expect((await preservation(root)).map(({ key }) => key)).toStrictEqual([]);
  });

  test('no merge base (no origin/main): nothing from this check', async () => {
    const root = repo({ [`${MAP}/x.md`]: fragment('old') }, false);
    write(root, `${MAP}/x.md`, fragment('overwritten'));

    expect((await preservation(root)).map(({ key }) => key)).toStrictEqual([]);
  });
});
