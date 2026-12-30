import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { branch, storageDir, repoRoot } from '../../rails/hooks/lib/metrics.mjs';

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

describe('Git detection (bewaking-zichtbaar/AC-6)', () => {
  test('an empty .git directory yields no storage directory', () => {
    const cwd = temporaryDirectory();
    mkdirSync(path.join(cwd, '.git'));

    expect(storageDir(cwd, {})).toBeNull();
  });

  test('an invalid .git file does not count, also when a HEAD lies next to it', () => {
    const cwd = temporaryDirectory();
    writeFixture(path.join(cwd, '.git'), 'no gitdir reference\n');
    writeFixture(path.join(cwd, 'HEAD'), symbolicHead);

    expect(storageDir(cwd, {})).toBeNull();
  });

  test('a gitdir reference to a missing directory yields no storage directory', () => {
    const cwd = temporaryDirectory();
    writeFixture(path.join(cwd, '.git'), 'gitdir: missing\n');

    expect(storageDir(cwd, {})).toBeNull();
  });

  test.each([
    ['without HEAD', undefined],
    ['with an invalid HEAD', 'no ref or commit ID\n'],
    ['with an empty branch name', 'ref: refs/heads/\n'],
    ['with a commit ID of 41 digits', `${'a'.repeat(41)}\n`],
  ])('a gitdir reference %s yields no storage directory', (_description, head) => {
    const cwd = temporaryDirectory();
    const target = path.join(cwd, 'gitdata');
    mkdirSync(target);
    writeFixture(path.join(cwd, '.git'), 'gitdir: gitdata\n');
    if (head !== undefined) writeFixture(path.join(target, 'HEAD'), head);

    expect(storageDir(cwd, {})).toBeNull();
  });

  test('a gitdir reference with a directory as HEAD yields no storage directory', () => {
    const cwd = temporaryDirectory();
    mkdirSync(path.join(cwd, 'gitdata', 'HEAD'), { recursive: true });
    writeFixture(path.join(cwd, '.git'), 'gitdir: gitdata\n');

    expect(storageDir(cwd, {})).toBeNull();
  });

  test('searches upward past invalid .git markers to the valid checkout', () => {
    const root = temporaryDirectory();
    const nested = path.join(root, 'nested');
    const cwd = path.join(nested, 'child');
    writeFixture(path.join(root, '.git', 'HEAD'), symbolicHead);
    writeFixture(path.join(nested, '.git'), 'gitdir: missing\n');
    mkdirSync(path.join(cwd, '.git'), { recursive: true });

    expect(repoRoot(cwd)).toBe(root);
    expect(storageDir(cwd, {})).toBe(path.join(root, '.git', 'agent-meting'));
  });

  test.each(['refs/heads/foo..bar', 'refs/heads//main', 'refs/heads/release/.private', 'refs/heads/archive.lock/main'])(
    'skips a checkout with invalid HEAD ref %s',
    (ref) => {
      const root = temporaryDirectory();
      const nested = path.join(root, 'nested');
      writeFixture(path.join(root, '.git', 'HEAD'), symbolicHead);
      writeFixture(path.join(nested, '.git', 'HEAD'), `ref: ${ref}\n`);

      expect(repoRoot(nested)).toBe(root);
      expect(storageDir(nested, {})).toBe(path.join(root, '.git', 'agent-meting'));
    },
  );

  test('a normal checkout uses its .git directory from a subdirectory', () => {
    const root = temporaryDirectory();
    const cwd = path.join(root, 'src');
    mkdirSync(cwd);
    writeFixture(path.join(root, '.git', 'HEAD'), symbolicHead);

    expect(repoRoot(cwd)).toBe(root);
    expect(storageDir(cwd, {})).toBe(path.join(root, '.git', 'agent-meting'));
  });

  test('recognizes a checkout with a valid HEAD ref with several components', () => {
    const root = temporaryDirectory();
    const name = 'release/2026.11';
    writeFixture(path.join(root, '.git', 'HEAD'), `ref: refs/heads/${name}\n`);

    expect(repoRoot(root)).toBe(root);
    expect(branch(root)).toBe(name);
    expect(storageDir(root, {})).toBe(path.join(root, '.git', 'agent-meting'));
  });

  test('recognizes a checkout and keeps non-breaking spaces in the branch name', () => {
    const root = temporaryDirectory();
    const name = 'feature\u00a0branch\u00a0';
    writeFixture(path.join(root, '.git', 'HEAD'), `ref: refs/heads/${name}\n`);

    expect({ root: repoRoot(root), branch: branch(root), storage: storageDir(root, {}) }).toEqual({
      root,
      branch: name,
      storage: path.join(root, '.git', 'agent-meting'),
    });
  });

  test.each([40, 64])('a worktree with detached HEAD (%i digits) uses the shared Git directory', (length) => {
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
    expect(storageDir(worktree, {})).toBe(path.join(common, 'agent-meting'));
  });

  test('an explicit METRICS_DIR takes precedence over the storage directory of the checkout', () => {
    const cwd = temporaryDirectory();
    const explicit = path.join(cwd, 'custom');
    writeFixture(path.join(cwd, '.git', 'HEAD'), symbolicHead);

    expect(storageDir(cwd, { METRICS_DIR: explicit })).toBe(explicit);
  });
});
