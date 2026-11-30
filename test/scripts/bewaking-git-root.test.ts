import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { branch, opslagmap, repoRoot } from '../../rails/hooks/lib/meting.mjs';

const fixtures: string[] = [];
const symbolicHead = 'ref: refs/heads/main\n';

afterEach(() => {
  for (const fixture of fixtures.splice(0)) rmSync(fixture, { recursive: true, force: true });
});

function temporaryDirectory() {
  const fixture = mkdtempSync(path.join(tmpdir(), 'bewaking-git-root-'));
  fixtures.push(fixture);
  return fixture;
}

function writeFixture(file: string, contents: string) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, contents);
}

describe('Git-detectie (bewaking-zichtbaar/AC-6)', () => {
  test('een lege .git-map levert geen opslagmap op', () => {
    const cwd = temporaryDirectory();
    mkdirSync(path.join(cwd, '.git'));

    expect(opslagmap(cwd, {})).toBeNull();
  });

  test('een ongeldig .git-bestand telt niet mee, ook als er een HEAD naast ligt', () => {
    const cwd = temporaryDirectory();
    writeFixture(path.join(cwd, '.git'), 'geen gitdir-verwijzing\n');
    writeFixture(path.join(cwd, 'HEAD'), symbolicHead);

    expect(opslagmap(cwd, {})).toBeNull();
  });

  test('een gitdir-verwijzing naar een ontbrekende map levert geen opslagmap op', () => {
    const cwd = temporaryDirectory();
    writeFixture(path.join(cwd, '.git'), 'gitdir: ontbreekt\n');

    expect(opslagmap(cwd, {})).toBeNull();
  });

  test.each([
    ['zonder HEAD', undefined],
    ['met een ongeldige HEAD', 'geen ref of commit-ID\n'],
    ['met een lege branchnaam', 'ref: refs/heads/\n'],
    ['met een commit-ID van 41 cijfers', `${'a'.repeat(41)}\n`],
  ])('een gitdir-verwijzing %s levert geen opslagmap op', (_description, head) => {
    const cwd = temporaryDirectory();
    const target = path.join(cwd, 'gitdata');
    mkdirSync(target);
    writeFixture(path.join(cwd, '.git'), 'gitdir: gitdata\n');
    if (head !== undefined) writeFixture(path.join(target, 'HEAD'), head);

    expect(opslagmap(cwd, {})).toBeNull();
  });

  test('een gitdir-verwijzing met een map als HEAD levert geen opslagmap op', () => {
    const cwd = temporaryDirectory();
    mkdirSync(path.join(cwd, 'gitdata', 'HEAD'), { recursive: true });
    writeFixture(path.join(cwd, '.git'), 'gitdir: gitdata\n');

    expect(opslagmap(cwd, {})).toBeNull();
  });

  test('zoekt langs ongeldige .git-markers omhoog naar de geldige checkout', () => {
    const root = temporaryDirectory();
    const nested = path.join(root, 'nested');
    const cwd = path.join(nested, 'child');
    writeFixture(path.join(root, '.git', 'HEAD'), symbolicHead);
    writeFixture(path.join(nested, '.git'), 'gitdir: ontbreekt\n');
    mkdirSync(path.join(cwd, '.git'), { recursive: true });

    expect(repoRoot(cwd)).toBe(root);
    expect(opslagmap(cwd, {})).toBe(path.join(root, '.git', 'agent-meting'));
  });

  test.each(['refs/heads/foo..bar', 'refs/heads//main', 'refs/heads/release/.private', 'refs/heads/archive.lock/main'])(
    'slaat een checkout met ongeldige HEAD-ref %s over',
    (ref) => {
      const root = temporaryDirectory();
      const nested = path.join(root, 'nested');
      writeFixture(path.join(root, '.git', 'HEAD'), symbolicHead);
      writeFixture(path.join(nested, '.git', 'HEAD'), `ref: ${ref}\n`);

      expect(repoRoot(nested)).toBe(root);
      expect(opslagmap(nested, {})).toBe(path.join(root, '.git', 'agent-meting'));
    },
  );

  test('een gewone checkout gebruikt zijn .git-map vanaf een onderliggende map', () => {
    const root = temporaryDirectory();
    const cwd = path.join(root, 'src');
    mkdirSync(cwd);
    writeFixture(path.join(root, '.git', 'HEAD'), symbolicHead);

    expect(repoRoot(cwd)).toBe(root);
    expect(opslagmap(cwd, {})).toBe(path.join(root, '.git', 'agent-meting'));
  });

  test('herkent een checkout met een geldige HEAD-ref met meerdere componenten', () => {
    const root = temporaryDirectory();
    const name = 'release/2026.11';
    writeFixture(path.join(root, '.git', 'HEAD'), `ref: refs/heads/${name}\n`);

    expect(repoRoot(root)).toBe(root);
    expect(branch(root)).toBe(name);
    expect(opslagmap(root, {})).toBe(path.join(root, '.git', 'agent-meting'));
  });

  test('herkent een checkout en behoudt vaste spaties in de branchnaam', () => {
    const root = temporaryDirectory();
    const name = 'feature\u00a0branch\u00a0';
    writeFixture(path.join(root, '.git', 'HEAD'), `ref: refs/heads/${name}\n`);

    expect({ root: repoRoot(root), branch: branch(root), storage: opslagmap(root, {}) }).toEqual({
      root,
      branch: name,
      storage: path.join(root, '.git', 'agent-meting'),
    });
  });

  test.each([40, 64])('een worktree met detached HEAD (%i cijfers) gebruikt de gedeelde Git-map', (length) => {
    const fixture = temporaryDirectory();
    const common = path.join(fixture, 'checkout', '.git');
    const worktree = path.join(fixture, 'linked checkout');
    const gitDir = path.join(common, 'worktrees', 'linked');
    writeFixture(path.join(common, 'HEAD'), symbolicHead);
    writeFixture(path.join(worktree, '.git'), `gitdir: ${path.relative(worktree, gitDir)}\n`);
    writeFixture(path.join(gitDir, 'HEAD'), `${'a'.repeat(length)}\n`);
    writeFixture(path.join(gitDir, 'commondir'), '../..\n');

    expect(repoRoot(worktree)).toBe(worktree);
    expect(branch(worktree)).toBe('detached');
    expect(opslagmap(worktree, {})).toBe(path.join(common, 'agent-meting'));
  });

  test('een expliciete METING_DIR gaat voor op de opslagmap van de checkout', () => {
    const cwd = temporaryDirectory();
    const explicit = path.join(cwd, 'custom');
    writeFixture(path.join(cwd, '.git', 'HEAD'), symbolicHead);

    expect(opslagmap(cwd, { METING_DIR: explicit })).toBe(explicit);
  });
});
