import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { docsKrimp } from '../../scripts/kit/check-docs.mjs';

// Lesson #877: a PR on a reused branch name overwrote a changelog fragment that was already on main and not yet
// released. A changed fragment (status M against the merge base with origin/main) is a blocking finding.
const MAP = 'docs/template-changelog.d';
const SLEUTEL = 'docs:fragment-behoud:';
const fragment = (tekst: string) => `---\nkind: fix\n---\n\n- ${tekst}\n\n### When updating\n\n- nothing\n`;

const mappen: string[] = [];
afterEach(() => {
  for (const map of mappen.splice(0)) rmSync(map, { recursive: true, force: true });
});

function git(root: string, ...args: string[]): void {
  const uit = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], {
    cwd: root,
  });
  expect(uit.status, uit.stderr.toString()).toBe(0);
}

function schrijf(root: string, naam: string, inhoud: string): void {
  mkdirSync(path.dirname(path.join(root, naam)), { recursive: true });
  writeFileSync(path.join(root, naam), inhoud);
}

/** Fixture repo with a base commit that is origin/main; after that the test can make changes. */
function repo(bestanden: Record<string, string>, metOrigin = true): string {
  const root = mkdtempSync(path.join(tmpdir(), 'fragment-behoud-'));
  mappen.push(root);
  git(root, 'init', '-q');
  for (const [naam, inhoud] of Object.entries(bestanden)) schrijf(root, naam, inhoud);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'base');
  if (metOrigin) git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return root;
}

function commit(root: string): void {
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'change');
}

async function behoud(root: string) {
  const alle = await docsKrimp(root);
  return alle.filter(({ key }) => key.startsWith(SLEUTEL));
}

describe('docs:fragment-behoud: a changed fragment is a violation', () => {
  test('committed change (M) against the merge base: key with the file name', async () => {
    const root = repo({ [`${MAP}/x.md`]: fragment('old') });
    schrijf(root, `${MAP}/x.md`, fragment('overwritten'));
    commit(root);

    expect((await behoud(root)).map(({ key }) => key)).toStrictEqual([`${SLEUTEL}x.md`]);
  });

  test('an uncommitted change in the worktree counts too', async () => {
    const root = repo({ [`${MAP}/x.md`]: fragment('old') });
    schrijf(root, `${MAP}/x.md`, fragment('overwritten'));

    expect((await behoud(root)).map(({ key }) => key)).toStrictEqual([`${SLEUTEL}x.md`]);
  });

  test('the message names the path and the way out: a new fragment with suffix -2', async () => {
    const root = repo({ [`${MAP}/x.md`]: fragment('old') });
    schrijf(root, `${MAP}/x.md`, fragment('overwritten'));
    const melding = (await behoud(root)).map(({ message }) => message).join('\n');

    expect(melding).toContain(`${MAP}/x.md`);
    expect(melding).toMatch(/new fragment/);
    expect(melding).toContain('-2');
  });

  test('two changed fragments each give their own key', async () => {
    const root = repo({ [`${MAP}/a.md`]: fragment('a'), [`${MAP}/b.md`]: fragment('b') });
    schrijf(root, `${MAP}/a.md`, fragment('a2'));
    schrijf(root, `${MAP}/b.md`, fragment('b2'));

    expect((await behoud(root)).map(({ key }) => key).sort()).toStrictEqual([`${SLEUTEL}a.md`, `${SLEUTEL}b.md`]);
  });
});

describe('docs:fragment-behoud: no violation', () => {
  test('a new fragment (A)', async () => {
    const root = repo({ [`${MAP}/x.md`]: fragment('old') });
    schrijf(root, `${MAP}/x-2.md`, fragment('new'));
    commit(root);

    expect((await behoud(root)).map(({ key }) => key)).toStrictEqual([]);
  });

  test('a deleted fragment (D): template:release deletes them', async () => {
    const root = repo({ [`${MAP}/x.md`]: fragment('old') });
    rmSync(path.join(root, MAP, 'x.md'));
    commit(root);

    expect((await behoud(root)).map(({ key }) => key)).toStrictEqual([]);
  });

  test('a changed README.md in the fragment folder', async () => {
    const root = repo({ [`${MAP}/README.md`]: '# Fragments\n' });
    schrijf(root, `${MAP}/README.md`, '# Fragments\n\nmore explanation\n');

    expect((await behoud(root)).map(({ key }) => key)).toStrictEqual([]);
  });

  test('a changed file outside the fragment folder', async () => {
    const root = repo({ 'docs/ander.md': 'a\n' });
    schrijf(root, 'docs/ander.md', 'b\n');

    expect((await behoud(root)).map(({ key }) => key)).toStrictEqual([]);
  });

  test('no merge base (no origin/main): nothing from this check', async () => {
    const root = repo({ [`${MAP}/x.md`]: fragment('old') }, false);
    schrijf(root, `${MAP}/x.md`, fragment('overwritten'));

    expect((await behoud(root)).map(({ key }) => key)).toStrictEqual([]);
  });
});
