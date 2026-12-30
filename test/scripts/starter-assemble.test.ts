import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';
import { assemble, globToRegExp, manifestFiles, overlayTarget, plan } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';

// Repo split step 3: scripts/kit/starter-assemble.mjs builds the starter from .kit/starter.json plus starter/.

const REAL_REPO = path.join(import.meta.dirname, '../..');
const dirs: string[] = [];

function tmp(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'starter-assemble-'));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function put(root: string, rel: string, content: string): void {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  writeFileSync(path.join(root, rel), content);
}

function listAll(root: string, base = root): string[] {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(root, entry.name);
    return entry.isDirectory() ? listAll(full, base) : [path.relative(base, full).split(path.sep).join('/')];
  });
}

/** A small fake repo: two manifest files, one unlisted file, and a starter/ folder with every mapping. */
function fakeRepo(): string {
  const repo = tmp();
  put(
    repo,
    '.kit/starter.json',
    JSON.stringify({ files: ['a.txt', 'docs/golden-path.md', 'CLAUDE.md'], classes: { kit: ['**'] } }),
  );
  put(repo, 'a.txt', 'a');
  put(repo, 'docs/golden-path.md', 'template golden path');
  put(repo, 'CLAUDE.md', 'template claude');
  put(repo, 'unlisted.txt', 'must not travel');
  put(repo, 'starter/docs/golden-path.md', 'app golden path');
  put(repo, 'starter/CLAUDE.md', 'app claude');
  put(repo, 'starter/github/CODEOWNERS', 'owners');
  put(repo, 'starter/hooks/guard.mjs', 'guard');
  put(repo, 'starter/.claude/settings.json', '{}');
  return repo;
}

describe('overlayTarget', () => {
  test.each([
    ['github/CODEOWNERS', '.github/CODEOWNERS'],
    ['github/workflows/ci.yml', '.github/workflows/ci.yml'],
    ['hooks/guard.mjs', '.claude/hooks/guard.mjs'],
    ['docs/golden-path.md', 'docs/golden-path.md'],
    ['CLAUDE.md', 'CLAUDE.md'],
    ['.claude/agents/developer.md', '.claude/agents/developer.md'],
    ['githubby/x', 'githubby/x'],
    ['eslint.config.js.overlay', 'eslint.config.js'],
    ['github/a.yml.overlay', '.github/a.yml'],
  ])('%s -> %s', (from, to) => {
    expect(overlayTarget(from)).toBe(to);
  });
});

describe('assemble (fake repo)', () => {
  test('maps starter/ and lets it override the manifest copy', () => {
    const repo = fakeRepo();
    const target = path.join(tmp(), 'out');

    const result = assemble(target, { repo, trial: true });

    expect(readFileSync(path.join(target, 'a.txt'), 'utf8')).toBe('a');
    expect(readFileSync(path.join(target, 'docs/golden-path.md'), 'utf8')).toBe('app golden path');
    expect(readFileSync(path.join(target, 'CLAUDE.md'), 'utf8')).toBe('app claude');
    expect(readFileSync(path.join(target, '.github/CODEOWNERS'), 'utf8')).toBe('owners');
    expect(readFileSync(path.join(target, '.claude/hooks/guard.mjs'), 'utf8')).toBe('guard');
    expect(existsSync(path.join(target, '.claude/settings.json'))).toBe(true);
    expect(result.overridden.sort()).toEqual(['CLAUDE.md', 'docs/golden-path.md']);
    expect(result.copied).toBe(3);
    // Three replace nothing, two replace a manifest file, one is the list of classes.
    expect(result.overlaid).toBe(6);
    expect(result.total).toBe(listAll(target).length);
  });

  test('copies nothing outside the manifest and starter/', () => {
    const repo = fakeRepo();
    const target = path.join(tmp(), 'out');

    assemble(target, { repo, trial: true });

    expect(listAll(target).sort()).toEqual(
      [
        '.claude/hooks/guard.mjs',
        '.claude/settings.json',
        '.github/CODEOWNERS',
        '.kit/classes.json',
        '.kit/owned.json',
        'CLAUDE.md',
        'a.txt',
        'docs/golden-path.md',
      ].sort(),
    );
    expect(existsSync(path.join(target, 'unlisted.txt'))).toBe(false);
    expect(existsSync(path.join(target, 'starter'))).toBe(false);
  });

  test('accepts an existing empty target', () => {
    const repo = fakeRepo();
    const target = tmp();

    expect(() => assemble(target, { repo, trial: true })).not.toThrow();
  });

  test('refuses a non-empty target, unless --force', () => {
    const repo = fakeRepo();
    const target = tmp();
    put(target, 'existing.txt', 'x');

    expect(() => assemble(target, { repo, trial: true })).toThrow(/not empty/);
    expect(existsSync(path.join(target, 'a.txt'))).toBe(false);
    assemble(target, { repo, trial: true, force: true });
    expect(existsSync(path.join(target, 'a.txt'))).toBe(true);
    expect(existsSync(path.join(target, 'existing.txt'))).toBe(true);
  });

  test('refuses a target inside the repo (and the repo itself)', () => {
    const repo = fakeRepo();

    expect(() => assemble(path.join(repo, 'out'), { repo, trial: true, force: true })).toThrow(/inside the repo/);
    expect(() => assemble(repo, { repo, trial: true, force: true })).toThrow(/inside the repo/);
    expect(existsSync(path.join(repo, 'out'))).toBe(false);
  });

  test('refuses a target that is a file', () => {
    const repo = fakeRepo();
    const target = path.join(tmp(), 'file');
    writeFileSync(target, 'x');

    expect(() => assemble(target, { repo, trial: true })).toThrow(/not a directory/);
  });

  test.each([['../escape.txt'], ['/etc/passwd'], ['a/../a.txt'], ['missing.txt']])(
    'refuses manifest path %s',
    (bad) => {
      const repo = fakeRepo();
      put(repo, '.kit/starter.json', JSON.stringify({ files: [bad] }));

      expect(() => assemble(path.join(tmp(), 'out'), { repo, trial: true })).toThrow(/manifest/);
    },
  );

  test('refuses a symlink in starter/', () => {
    const repo = fakeRepo();
    symlinkSync('/etc/hostname', path.join(repo, 'starter/link'));

    expect(() => assemble(path.join(tmp(), 'out'), { repo, trial: true })).toThrow(/symlink/);
  });
});

describe('the real repo', () => {
  test('every manifest file lands in the assembled starter, and only manifest and starter/ files do', () => {
    if (!inTemplate(REAL_REPO)) return;

    const target = path.join(tmp(), 'out');

    const result = assemble(target, { repo: REAL_REPO, trial: true });

    const landed = new Set(listAll(target));
    const manifest = manifestFiles(REAL_REPO);
    for (const rel of manifest) expect(landed.has(rel), rel).toBe(true);
    const starterFiles = listAll(path.join(REAL_REPO, 'starter')).map((rel) => overlayTarget(rel));
    // Specs starter-release and app-knows-its-kit: the assembly makes these itself.
    const derived = ['.kit/release-notes.md', '.kit/classes.json', '.kit/owned.json'];
    expect([...landed].sort()).toEqual([...new Set([...manifest, ...starterFiles, ...derived])].sort());
    expect(result.total).toBe(landed.size);
  });

  test('the starter versions win: the starter gouden-pad, settings.json and CODEOWNERS', () => {
    if (!inTemplate(REAL_REPO)) return;

    const target = path.join(tmp(), 'out');

    assemble(target, { repo: REAL_REPO, trial: true });

    for (const [landed, source] of [
      ['docs/golden-path.md', 'starter/docs/golden-path.md'],
      ['.claude/settings.json', 'starter/.claude/settings.json'],
      ['.github/CODEOWNERS', 'starter/github/CODEOWNERS'],
      ['package.json', 'starter/package.json'],
    ] as const) {
      expect(readFileSync(path.join(target, landed), 'utf8'), landed).toBe(
        readFileSync(path.join(REAL_REPO, source), 'utf8'),
      );
    }
  });

  test('the assembled spec skeleton and snapshot scripts carry no kit wording or kit-only route', () => {
    if (!inTemplate(REAL_REPO)) return;

    const target = path.join(tmp(), 'out');

    assemble(target, { repo: REAL_REPO, trial: true });

    const kitOnly: [string, RegExp, [string, ...string[]]][] = [
      ['--from-pr', /--from-pr|--van-pr/, ['--from-pr', '--van-pr']],
      ['snapshot-from-ci', /snapshot-(from|van)-ci/, ['snapshot-from-ci.mjs']],
      ['agent-walkthrough', /agent-(walkthrough|doorloop)/, ['docs/operations/agent-walkthrough.md']],
      ['a template ADR number', /\bADR \d{4}\b/, ['ADR 0042', '(ADR 0104)']],
      ['the ratchet', /ratchet/i, ['pnpm ratchet']],
      ['the Dutch golden-path heading', /Padparameters/, ['"Padparameters en foutvolgorde"']],
      ['a kit spec name', /\(spec [a-z-]+/, ['(spec spec-koppen)']],
      ['framework §', /framework\s§/, ['framework §6']],
      ['docs/new-app.md', /nieuwe-app|new-app/, ['(docs/new-app.md, error table)']],
      ['check-docs', /check-docs/, ['`check-docs` checks the']],
      ['facts.mjs', /feiten|facts\.mjs/, ['node scripts/kit/facts.mjs components']],
      ['the table-pattern review', /table-pattern review/, ['(table-pattern review, B2)']],
      ['Wat standhoudt', /Wat standhoudt/, ['rows under `Wat standhoudt` and']],
      ['a lesson number', /lesson #\d+/, ['(lesson #810)']],
    ];
    for (const rel of ['scripts/kit/templates/spec.md.tmpl', 'scripts/db-generate.sh', 'scripts/check-snapshot.sh']) {
      const text = readFileSync(path.join(target, rel), 'utf8');
      for (const [name, pattern, forms] of kitOnly) {
        expect(() => {
          expectAbsent(text, pattern, { recognizes: forms });
        }, `${rel}: ${name}`).not.toThrow();
      }
    }
    expect(readFileSync(path.join(target, 'scripts/kit/templates/spec.md.tmpl'), 'utf8')).toContain(
      '"Path parameters and error order"',
    );
  });

  test('the assembled snapshot scripts stay executable and the kit scripts keep their route', () => {
    if (!inTemplate(REAL_REPO)) return;

    const target = path.join(tmp(), 'out');

    assemble(target, { repo: REAL_REPO, trial: true });

    for (const rel of ['scripts/db-generate.sh', 'scripts/check-snapshot.sh'])
      expect(statSync(path.join(target, rel)).mode & 0o111, rel).not.toBe(0);
    expect(readFileSync(path.join(REAL_REPO, 'scripts/db-generate.sh'), 'utf8')).toContain('--van-pr|--from-pr');
  });

  test('the CLI prints a summary and refuses a missing target', () => {
    if (!inTemplate(REAL_REPO)) return;

    const target = path.join(tmp(), 'out');
    const script = path.join(REAL_REPO, 'scripts/kit/starter-assemble.mjs');

    const ok = spawnSync('node', [script, target, '--trial'], { encoding: 'utf8' });
    const bad = spawnSync('node', [script], { encoding: 'utf8' });
    const again = spawnSync('node', [script, target, '--trial'], { encoding: 'utf8' });

    expect(ok.status).toBe(0);
    expect(ok.stdout).toContain('manifest files copied');
    expect(bad.status).toBe(2);
    expect(again.status).toBe(1);
    expect(again.stderr).toContain('not empty');
  });
});

describe('starter CI', () => {
  // CHANGED (check-kit, R-TEST-02): `check:kit` runs on pull_request_target, so that trigger counts as well.
  test('check-kit/AC-34: the job names of all workflows that run on a PR are exactly the required checks', () => {
    const ruleset = readFileSync(path.join(REAL_REPO, 'starter/github/ruleset.json'), 'utf8');
    const map = path.join(REAL_REPO, 'starter/github/workflows');
    const onPr = readdirSync(map)
      .map((file) => readFileSync(path.join(map, file), 'utf8'))
      .filter((text) => /^ {2}pull_request(?:_target)?:/m.test(text));
    const contexts = [...ruleset.matchAll(/"context":\s*"([^"]+)"/g)].map((m) => m[1] ?? '');
    const names = onPr.flatMap((text) => {
      const literal = [...text.matchAll(/^ {4}name: (?!\$\{\{)(.+)$/gm)].map((m) => (m[1] ?? '').trim());
      const matrix = [...text.matchAll(/^ {8}check: \[([^\]]+)\]$/gm)].flatMap((m) =>
        (m[1] ?? '').split(',').map((c) => c.trim()),
      );
      return [...literal, ...matrix];
    });

    expect(contexts).toEqual(expect.arrayContaining(['check:kit', 'image', 'osv-scanner']));
    expect(names.sort()).toEqual([...contexts].sort());
    // 15368 is GitHub Actions: no other app can report the check.
    expect(ruleset).toContain('{ "context": "check:kit", "integration_id": 15368 }');
  });
});

describe('starter CodeQL (off by default)', () => {
  test('codeql.yml has only a manual trigger and the ruleset names no codeql check', () => {
    const codeql = readFileSync(path.join(REAL_REPO, 'starter/github/workflows/codeql.yml'), 'utf8');
    const ruleset = readFileSync(path.join(REAL_REPO, 'starter/github/ruleset.json'), 'utf8');
    const on = /^on:\n((?: {2}.*\n|\n)+)/m.exec(codeql)?.[1] ?? '';
    const triggers = [...on.matchAll(/^ {2}([a-z_]+):/gm)].map((m) => m[1]);

    expect(triggers).toEqual(['workflow_dispatch']);
    expect(ruleset.toLowerCase()).not.toContain('codeql');
  });
});

describe('trees and rootFiles', () => {
  function treeRepo(): string {
    const repo = tmp();
    put(
      repo,
      '.kit/starter.json',
      JSON.stringify({
        files: ['one.txt'],
        rootFiles: ['root.json'],
        trees: [{ path: 'src', exclude: ['src/skip.ts', '**/*.bak', 'src/gen/**'] }],
        classes: { kit: ['**'] },
      }),
    );
    for (const rel of [
      'one.txt',
      'root.json',
      'src/a.ts',
      'src/deep/b.ts',
      'src/skip.ts',
      'src/x.bak',
      'src/deep/y.bak',
      'src/gen/g.ts',
      'other/c.ts',
    ]) {
      put(repo, rel, rel);
    }
    return repo;
  }

  test('a tree is copied whole minus its exclude globs; files and rootFiles are added', () => {
    const repo = treeRepo();

    expect(manifestFiles(repo)).toEqual(['one.txt', 'root.json', 'src/a.ts', 'src/deep/b.ts']);
    const target = path.join(tmp(), 'out');
    assemble(target, { repo, trial: true });
    expect(listAll(target).sort()).toEqual([
      '.kit/classes.json',
      '.kit/owned.json',
      'one.txt',
      'root.json',
      'src/a.ts',
      'src/deep/b.ts',
    ]);
  });

  test('a file listed twice (files and tree) lands once', () => {
    const repo = treeRepo();
    put(repo, '.kit/starter.json', JSON.stringify({ files: ['src/a.ts'], trees: [{ path: 'src' }] }));

    expect(manifestFiles(repo).filter((f) => f === 'src/a.ts')).toHaveLength(1);
  });

  test.each([['../up'], ['/abs'], ['src/'], ['missing']])('refuses tree path %s', (bad) => {
    const repo = treeRepo();
    put(repo, '.kit/starter.json', JSON.stringify({ trees: [{ path: bad }] }));

    expect(() => manifestFiles(repo)).toThrow(/manifest tree/);
  });

  test('refuses a symlink inside a tree', () => {
    const repo = treeRepo();
    symlinkSync('/etc/hostname', path.join(repo, 'src/link'));

    expect(() => manifestFiles(repo)).toThrow(/symlink/);
  });

  test('globs: ** crosses directories, * stays in one segment, ? is one character', () => {
    expect(globToRegExp('a/**/c.ts').test('a/c.ts')).toBe(true);
    expect(globToRegExp('a/**/c.ts').test('a/b/d/c.ts')).toBe(true);
    expect(globToRegExp('a/*.ts').test('a/b/c.ts')).toBe(false);
    expect(globToRegExp('a/?.ts').test('a/b.ts')).toBe(true);
    expect(globToRegExp('a/?.ts').test('a/bb.ts')).toBe(false);
    expect(globToRegExp('a.b').test('axb')).toBe(false);
  });
});

describe('symlinks', () => {
  /** A fake repo plus an outside directory with real content that links point to. */
  function setup() {
    const repo = fakeRepo();
    const outside = tmp();
    put(outside, 'real.txt', 'outside');
    return { repo, outside };
  }

  test('a manifest file that is a symlink is refused', () => {
    const { repo, outside } = setup();
    rmSync(path.join(repo, 'a.txt'));
    symlinkSync(path.join(outside, 'real.txt'), path.join(repo, 'a.txt'));

    expect(() => assemble(path.join(tmp(), 'out'), { repo, trial: true })).toThrow(/a\.txt is a symlink/);
  });

  test('a manifest file below a symlinked directory is refused', () => {
    const { repo, outside } = setup();
    symlinkSync(outside, path.join(repo, 'linked'));
    put(outside, 'inner.txt', 'x');
    put(repo, '.kit/starter.json', JSON.stringify({ files: ['linked/inner.txt'] }));

    expect(() => assemble(path.join(tmp(), 'out'), { repo, trial: true })).toThrow(/linked is a symlink/);
  });

  test('a rootFile that is a symlink is refused', () => {
    const { repo, outside } = setup();
    symlinkSync(path.join(outside, 'real.txt'), path.join(repo, 'root.json'));
    put(repo, '.kit/starter.json', JSON.stringify({ rootFiles: ['root.json'] }));

    expect(() => assemble(path.join(tmp(), 'out'), { repo, trial: true })).toThrow(/root\.json is a symlink/);
  });

  test('a tree root that is a symlink is refused', () => {
    const { repo, outside } = setup();
    symlinkSync(outside, path.join(repo, 'tree'));
    put(repo, '.kit/starter.json', JSON.stringify({ trees: [{ path: 'tree' }] }));

    expect(() => assemble(path.join(tmp(), 'out'), { repo, trial: true })).toThrow(/tree is a symlink/);
  });

  test('a tree root below a symlinked directory is refused', () => {
    const { repo, outside } = setup();
    mkdirSync(path.join(outside, 'sub'));
    symlinkSync(outside, path.join(repo, 'via'));
    put(repo, '.kit/starter.json', JSON.stringify({ trees: [{ path: 'via/sub' }] }));

    expect(() => assemble(path.join(tmp(), 'out'), { repo, trial: true })).toThrow(/via is a symlink/);
  });

  test('a starter/ root that is a symlink is refused', () => {
    const { repo, outside } = setup();
    rmSync(path.join(repo, 'starter'), { recursive: true });
    symlinkSync(outside, path.join(repo, 'starter'));

    expect(() => assemble(path.join(tmp(), 'out'), { repo, trial: true })).toThrow(/starter is a symlink/);
  });

  test('a symlinked directory inside starter/ is refused', () => {
    const { repo, outside } = setup();
    symlinkSync(outside, path.join(repo, 'starter/linkdir'));

    expect(() => assemble(path.join(tmp(), 'out'), { repo, trial: true })).toThrow(/linkdir is a symlink/);
  });

  test('a target that is a symlink is refused, even to an empty directory', () => {
    const { repo, outside } = setup();
    const empty = path.join(outside, 'empty');
    mkdirSync(empty);
    const target = path.join(tmp(), 'link');
    symlinkSync(empty, target);

    expect(() => assemble(target, { repo, trial: true })).toThrow(/target .* is a symlink/);
    expect(readdirSync(empty)).toEqual([]);
  });

  test('with --force, an existing directory in the target that is a symlink is refused and nothing is written', () => {
    const { repo, outside } = setup();
    const target = tmp();
    symlinkSync(outside, path.join(target, 'docs'));

    expect(() => assemble(target, { repo, trial: true, force: true })).toThrow(/docs is a symlink/);
    expect(existsSync(path.join(outside, 'golden-path.md'))).toBe(false);
    expect(existsSync(path.join(target, 'a.txt'))).toBe(false);
  });

  test('with --force, an existing file in the target that is a symlink is refused', () => {
    const { repo, outside } = setup();
    const target = tmp();
    symlinkSync(path.join(outside, 'real.txt'), path.join(target, 'a.txt'));

    expect(() => assemble(target, { repo, trial: true, force: true })).toThrow(/a\.txt is a symlink/);
    expect(readFileSync(path.join(outside, 'real.txt'), 'utf8')).toBe('outside');
  });

  test('a target that reaches the repo through a symlink is refused (realpath check)', () => {
    const { repo } = setup();
    const link = path.join(tmp(), 'to-repo');
    symlinkSync(repo, link);

    expect(() => assemble(path.join(link, 'out'), { repo, trial: true })).toThrow(/inside the repo/);
    expect(existsSync(path.join(repo, 'out'))).toBe(false);
  });

  test('a directory named ..foo inside the repo is inside; a sibling of the repo is not', () => {
    const { repo } = setup();

    expect(() => assemble(path.join(repo, '..foo'), { repo, trial: true })).toThrow(/inside the repo/);
    expect(() => assemble(`${repo}-sibling`, { repo, trial: true })).not.toThrow();
    rmSync(`${repo}-sibling`, { recursive: true, force: true });
  });
});

describe('eslint-suppressions.json in the starter (spec kit-and-app-parts, PR 4a)', () => {
  const FILE = 'eslint-suppressions.json';
  const entry = (count: number) => ({ 'some/rule': { count } });
  const entries = { 'sub/b.txt': entry(2), 'gone.txt': entry(1), 'c.txt': entry(4), 'a.txt': entry(3) };

  function suppressedRepo(rootFiles: string[]): string {
    const repo = tmp();
    const manifest = { files: ['a.txt', 'sub/b.txt'], rootFiles, classes: { kit: ['**'] } };
    put(repo, '.kit/starter.json', JSON.stringify(manifest));
    for (const rel of ['a.txt', 'sub/b.txt', 'gone.txt', 'starter/c.txt']) put(repo, rel, rel);
    put(repo, FILE, JSON.stringify(entries));
    return repo;
  }

  test('kit-app-parts/AC-40: only the entries of files in the starter travel; an unnamed file changes nothing', () => {
    const target = path.join(tmp(), 'out');
    const without = path.join(tmp(), 'out');

    assemble(target, { repo: suppressedRepo([FILE]), trial: true });
    const result = assemble(without, { repo: suppressedRepo([]), trial: true });

    const kept = { 'sub/b.txt': entry(2), 'c.txt': entry(4), 'a.txt': entry(3) };
    expect(readFileSync(path.join(target, FILE), 'utf8')).toBe(`${JSON.stringify(kept, null, 2)}\n`);
    expect(listAll(without).sort()).toEqual(['.kit/classes.json', '.kit/owned.json', 'a.txt', 'c.txt', 'sub/b.txt']);
    expect(result.total).toBe(5);
  });

  // CHANGED (check-kit, R-TEST-02): the last three seed entries are solved at the source.
  test('kit-app-parts/AC-87: no entry names a seed file or a file outside the starter', () => {
    if (!inTemplate(REAL_REPO)) return;

    const target = path.join(tmp(), 'out');

    assemble(target, { repo: REAL_REPO, trial: true });

    const landed: unknown = JSON.parse(readFileSync(path.join(target, FILE), 'utf8'));
    const { classes } = plan(REAL_REPO);
    const files = typeof landed === 'object' && landed !== null ? Object.keys(landed) : [];
    expect(files.filter((rel) => !classes.has(rel))).toEqual([]);
    expect(files.length).toBeGreaterThan(0);
    expect(files.filter((rel) => classes.get(rel) === 'seed')).toEqual([]);
  });
});

// Spec file-system-race: in an app a starter file stands on the path it replaces, and takes the entry of that path.
describe('eslint-suppressions.json of files that starter/ replaces (spec file-system-race)', () => {
  type Suppressions = Record<string, Record<string, { count: number } | undefined> | undefined>;
  type Tree = { starter: string[]; inTemplate: (rel: string) => boolean; suppressions: Suppressions };

  const isSuppressions = (value: unknown): value is Suppressions => typeof value === 'object' && value !== null;

  /** The files under starter/ whose count of the rule would leave `pnpm lint` red in a new app. */
  function refused({ starter, inTemplate: has, suppressions }: Tree): string[] {
    const count = (file: string) => suppressions[file]?.['rails/file-system-race']?.count ?? 0;
    return starter.filter((rel) => {
      const target = overlayTarget(rel);
      return count(`starter/${rel}`) !== (has(target) ? count(target) : 0);
    });
  }

  test('file-system-race/AC-11: unequal counts and an entry on a new path are refused', () => {
    const of = (value: number) => ({ 'rails/file-system-race': { count: value } });
    const tree: Tree = {
      starter: ['equal.mjs', 'none.mjs', 'more.mjs', 'only-starter.mjs', 'only-template.mjs', 'hooks/guard.mjs'],
      inTemplate: (rel) => rel !== '.claude/hooks/guard.mjs',
      suppressions: {
        'starter/equal.mjs': of(2),
        'equal.mjs': of(2),
        'starter/more.mjs': of(2),
        'more.mjs': of(1),
        'starter/only-starter.mjs': of(1),
        'only-template.mjs': of(1),
        'starter/hooks/guard.mjs': of(1),
      },
    };

    expect(refused(tree)).toEqual(['more.mjs', 'only-starter.mjs', 'only-template.mjs', 'hooks/guard.mjs']);
  });

  test('file-system-race/AC-11: the real tree has no refused file', () => {
    if (!inTemplate(REAL_REPO)) return;

    const suppressions: unknown = JSON.parse(readFileSync(path.join(REAL_REPO, 'eslint-suppressions.json'), 'utf8'));
    if (!isSuppressions(suppressions)) throw new Error('eslint-suppressions.json is no object');
    const starter = listAll(path.join(REAL_REPO, 'starter'));
    expect(starter).toContain('hooks/guard.mjs');

    const found = refused({ starter, inTemplate: (rel) => existsSync(path.join(REAL_REPO, rel)), suppressions });

    expect(found).toEqual([]);
  });
});
