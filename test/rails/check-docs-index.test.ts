import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { docsShrink, docsMessages, docsViolations } from '../../scripts/kit/check-docs.mjs';
import { makeGateRepo, RATCHET, cleanUpRepos } from './repo-kit.ts';

// Spec gate-basis (docs/template/specs/gate-basis.md), AC-8 and AC-9: check-docs reads the tracked files with
// `git ls-files -z` and on an unstaged delete gives a readable result instead of a stack trace. Temporary git repos,
// no mocks.
const dirs: string[] = [];
afterEach(() => {
  cleanUpRepos();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]): string {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
  expect(r.status, `git ${args.join(' ')}: ${r.stderr}`).toBe(0);
  return r.stdout.trim();
}

function write(dir: string, files: Record<string, string>): void {
  for (const [filePath, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, filePath)), { recursive: true });
    writeFileSync(path.join(dir, filePath), content);
  }
}

/** A repo with `bestanden` tracked; the default `core.quotePath` is explicitly on. */
function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'check-docs-index-'));
  dirs.push(dir);
  write(dir, { 'package.json': JSON.stringify({ scripts: {} }), ...files });
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'core.quotePath', 'true');
  git(dir, 'add', '-A');
  return dir;
}

const keys = (list: readonly { key: string }[]) => list.map(({ key }) => key);

describe('gate-basis/AC-8: a non-ASCII path in the index', { timeout: 60_000 }, () => {
  const CAFE = 'docs/café.md';
  const files = {
    [CAFE]: '# Café\n\nText.\n',
    'docs/a.md': '# A\n\nSee [the café](café.md).\n',
    'README.md': '# Readme\n\nSee [café](docs/café.md).\n',
    // A path in backticks in an agent instruction counts as a reference: it must be in the list of tracked files.
    'AGENTS.md': '# Agents\n\nSee `docs/café.md`.\n',
  };

  test('gate-basis/AC-8: a tracked docs/café.md that a tracked document links to gives no dead link and no missing path', async () => {
    const dir = repo(files);
    expect(git(dir, 'ls-files')).toContain('"docs/caf\\303\\251.md"');
    const violations = keys(await docsViolations(dir));
    expect(violations.filter((key) => key.includes(':link:') || key.includes(':pad:'))).toStrictEqual([]);
    expect(violations.filter((key) => key.includes('index-zonder-bestand'))).toStrictEqual([]);
    expect(violations.filter((key) => key.includes('café') || key.includes('\\303'))).toStrictEqual([]);
  });

  test('gate-basis/AC-8: docsMeldingen works with the same path without an error', async () => {
    const dir = repo(files);
    await expect(docsMessages(dir)).resolves.toBeInstanceOf(Array);
  });

  // Without `-z` git quotes `docs/café.md` as "docs/caf\\303\\251.md": the path then falls outside all rules, also
  // those of the file itself. A dead link in the file must therefore be reported (evidence that it is read).
  test('gate-basis/AC-8: a dead link in docs/café.md itself is reported (the file counts for all rules)', async () => {
    const dir = repo({ ...files, [CAFE]: '# Café\n\nSee [gone](bestaat-niet.md).\n' });
    expect(keys(await docsViolations(dir))).toContain(`docs:${CAFE}:link:bestaat-niet.md`);
  });

  test('gate-basis/AC-8: a link to a path that is really missing stays a dead link (control of the red case)', async () => {
    const dir = repo({ ...files, 'docs/b.md': '# B\n\nSee [gone](bestaat-niet.md).\n' });
    const violations = keys(await docsViolations(dir));
    expect(violations).toContain('docs:docs/b.md:link:bestaat-niet.md');
    expect(violations.filter((key) => key.includes('café'))).toStrictEqual([]);
  });
});

describe('gate-basis/AC-9: a tracked .md file that was deleted with rm', { timeout: 120_000 }, () => {
  const GONE = 'docs/notities.md';
  const PATH = `docs:index-zonder-bestand:${GONE}`;
  const TEXT = `${GONE} is in the index but not on disk; git rm ${GONE} (delete) or git restore ${GONE} (restore)`;

  /** A template repo with origin/main and `docs/notities.md` tracked and committed, then deleted with `rm`. */
  function withRemovedNotes(): string {
    const dir = makeGateRepo({ extraFiles: { [GONE]: '# Notes\n\nText.\n' } });
    expect(git(dir, 'ls-files', GONE)).toBe(GONE);
    rmSync(path.join(dir, GONE));
    expect(git(dir, 'status', '--porcelain')).toBe(`D ${GONE}`);
    return dir;
  }

  test('gate-basis/AC-9: docsKrimp gives exactly one violation with the key docs:index-zonder-bestand:<pad> and the strict text', async () => {
    const dir = withRemovedNotes();
    const shrink = await docsShrink(dir);
    expect(shrink).toStrictEqual([{ key: PATH, message: TEXT }]);
  });

  test('gate-basis/AC-9: docsViolations and docsMeldingen skip the path without an error', async () => {
    const dir = withRemovedNotes();
    const violations = await docsViolations(dir);
    expect(keys(violations).filter((key) => key.includes(GONE))).toStrictEqual([]);
    const messages = await docsMessages(dir);
    expect(messages.filter((line) => line.includes(GONE))).toStrictEqual([]);
  });

  test('gate-basis/AC-9: pnpm ratchet does not end in an exception and names the path strictly, also locally without GITHUB_ACTIONS', () => {
    const dir = withRemovedNotes();
    const r = spawnSync(process.execPath, [RATCHET], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 100_000,
      env: { ...process.env, GITHUB_ACTIONS: '' },
    });
    expect(r.stderr).toContain(`✗ check-docs (krimp): ${PATH}\n  ${TEXT}`);
    expect(r.stderr).not.toContain('ENOENT');
    expect(r.stderr).not.toContain('    at ');
    expect(r.status).toBe(1);
  });

  test('gate-basis/AC-9: after git rm (the index follows the disk) there is no violation (control of the red case)', async () => {
    const dir = withRemovedNotes();
    git(dir, 'rm', '-q', '--cached', GONE);
    expect(keys(await docsShrink(dir)).filter((key) => key.includes('index-zonder-bestand'))).toStrictEqual([]);
  });
});
