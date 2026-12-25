import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { roadmapVanRepo } from '../../scripts/kit/check-roadmap.mjs';

// roadmap/AC-19 (lesson #1171): a roadmap of the fork point that git cannot read was read as "no roadmap there". Each
// case is a real repo in which one blob of the base is deleted, so exactly that read fails. Before the blob is lost, the
// same repo shows what the check says about the change.
const ROADMAP = 'docs/roadmap.md';
const ARCHIEF = 'docs/roadmap-archief.md';
const SCRIPT = path.resolve(import.meta.dirname, '../../scripts/kit/check-roadmap.mjs');
const PREFIX = 'the base cannot be read; roadmap checkmarks not checked: ';

const kop = (nu: string): string => `# Roadmap\n\n## Now\n\n${nu}## Next\n\n## Parked\n\n## Decisions\n`;
const ZONDER_NU = '# Roadmap\n\nEverything is free form now.\n';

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

function write(root: string, files: Record<string, string>): void {
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    writeFileSync(path.join(root, name), content);
  }
}

/** `base` committed as origin/main, then `head` committed on top. */
function repo(base: Record<string, string>, head: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'roadmap-unreadable-base-'));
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

/** Deletes the loose object of `file` on origin/main. */
function lose(root: string, file: string): void {
  const id = git(root, 'rev-parse', `origin/main:${file}`);
  rmSync(path.join(root, '.git/objects', id.slice(0, 2), id.slice(2)));
}

const keys = (root: string): string[] => roadmapVanRepo(root).map(({ key }) => key);

/** Exactly one violation, whose message names the failed git call on `file` and passes on what git said. */
function unreadable(root: string, file: string): void {
  const meldingen = roadmapVanRepo(root);
  expect(meldingen.map(({ key }) => key)).toStrictEqual(['roadmap:unreadable-base']);
  const message = meldingen[0]?.message ?? '';
  expect(message.slice(0, PREFIX.length)).toBe(PREFIX);
  expect(message).toMatch(new RegExp(`git [a-z-]+ .*${file.replaceAll('.', '\\.')}`));
  expect(message).toMatch(/fatal|error/);
}

/** The base roadmap has `## Now`; the branch removes the structure. */
const structuurWeg = (): string => repo({ [ROADMAP]: kop('') }, { [ROADMAP]: ZONDER_NU });

describe('a roadmap of the base that git cannot read is a violation', () => {
  test('roadmap/AC-19: a lost roadmap blob, while the branch removes ## Now', () => {
    const root = structuurWeg();
    expect(keys(root)).toStrictEqual(['roadmap:structuur']);
    lose(root, ROADMAP);

    unreadable(root, ROADMAP);
  });

  test('roadmap/AC-19: a lost roadmap blob gives nothing else: old checkmarks are not judged as new', () => {
    const root = repo({ [ROADMAP]: kop('- [x] Old item without a reference\n\n') }, { 'other.md': 'x\n' });
    expect(keys(root)).toStrictEqual([]);
    lose(root, ROADMAP);

    unreadable(root, ROADMAP);
  });

  test('roadmap/AC-19: a lost archive blob, while the branch closes a phase without a new recalibration line', () => {
    const archief = '# Archive\n\n### Fase 1\n\nHerijking fase 1: 2026-01-01, leespad 10 KB, trend down\n';
    const root = repo(
      { [ROADMAP]: kop('- [ ] The last task of phase 1\n\n'), [ARCHIEF]: archief },
      { [ROADMAP]: kop('') },
    );
    expect(keys(root)).toStrictEqual(['roadmap:herijking:1']);
    lose(root, ARCHIEF);

    unreadable(root, ARCHIEF);
  });

  // Here git ls-tree fails on the file, not git show; the listing of the whole base may not throw first.
  test('roadmap/AC-19: a lost docs tree of the base', () => {
    const root = structuurWeg();
    lose(root, 'docs');

    unreadable(root, ROADMAP);
  });

  test('roadmap/AC-19: the CLI exits 1 and prints the message', () => {
    const root = structuurWeg();
    lose(root, ROADMAP);

    const run = spawnSync(process.execPath, [SCRIPT], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, GITHUB_ACTIONS: '' },
    });

    expect(run.status, run.stdout).toBe(1);
    expect(run.stderr).toContain(`✗ check:roadmap: ${PREFIX}git `);
    expect(run.stderr).toMatch(/fatal|error/);
  });
});

describe('a file that is not in the base is no read failure', () => {
  test('roadmap/AC-19: roadmap and archive added by the branch give no violation', () => {
    const root = repo({ 'other.md': 'a\n' }, { [ROADMAP]: kop(''), [ARCHIEF]: '# Archive\n' });

    expect(roadmapVanRepo(root)).toStrictEqual([]);
  });
});
