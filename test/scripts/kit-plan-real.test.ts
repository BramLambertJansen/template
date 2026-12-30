// Spec kit-update, "Against the real check": the actions of a plan are carried out on a real tree, and kit-compare.mjs of
// the new release is started on it as check:kit starts it. AC-47, AC-49 and AC-83 need this repository itself, so they
// return at once in an app (starter-release/AC-25).
import { Buffer } from 'node:buffer';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, closeSync, existsSync, fstatSync, mkdirSync, openSync, readdirSync, readFileSync } from 'node:fs';
import { rmdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { pathLevel } from '../../rails/hooks/lib/path-table.mjs';
import { mergedLines } from '../../scripts/kit/kit-merged.mjs';
import { planUpdate, type Plan } from '../../scripts/kit/kit-plan.mjs';
import { assemble } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import * as fx from './check-kit-fixture.ts';
import * as kp from './kit-plan-fixture.ts';
import { base, generated, kit, seed, shared } from './kit-plan-fixture.ts';

const ROOT = path.join(import.meta.dirname, '../..');

vi.setConfig({ testTimeout: 110_000 });
afterAll(fx.removeApps);

function writeEntry(root: string, file: string, entry: kp.AppEntry): void {
  const target = path.join(root, file);
  mkdirSync(path.dirname(target), { recursive: true });
  if (typeof entry === 'string' || Buffer.isBuffer(entry)) writeFileSync(target, entry);
  else if ('text' in entry) {
    writeFileSync(target, entry.text);
    chmodSync(target, 0o755);
  } else throw new Error(`${file}: only regular files go to disk here`);
}

interface Repo {
  dir: string;
  gitDir: string;
}

function repository(at: fx.Harness, name: string, entries: kp.Entries): Repo {
  const dir = path.join(at.base, name);
  fx.git(at, at.base, ['init', '-q', '-b', 'main', dir]);
  for (const [file, entry] of Object.entries(entries)) writeEntry(dir, file, entry);
  return { dir, gitDir: path.join(dir, '.git') };
}

function commit(at: fx.Harness, repo: Repo): string {
  fx.git(at, repo.dir, ['add', '-A', '-f', '.']);
  fx.git(at, repo.dir, ['commit', '-q', '--no-verify', '--allow-empty', '-m', 'test: tree']);
  return fx.git(at, repo.dir, ['rev-parse', 'HEAD']);
}

/** A delete leaves no empty folder behind: a folder can become a file. */
function remove(root: string, file: string): void {
  rmSync(path.join(root, file));
  let folder = path.dirname(file);
  while (folder !== '.' && readdirSync(path.join(root, folder)).length === 0) {
    rmdirSync(path.join(root, folder));
    folder = path.dirname(folder);
  }
}

/** Carries the actions out in the order of the plan, the bytes of a write from the repository of the new release. */
function carryOut(app: Repo, released: Repo, actions: Plan['actions']): void {
  for (const action of actions) {
    if (action.do === 'delete') {
      remove(app.dir, action.path);
      continue;
    }
    const bytes =
      action.do === 'text'
        ? Buffer.from(action.text)
        : execFileSync('git', ['--git-dir', released.gitDir, 'cat-file', 'blob', action.oid], { maxBuffer: 1 << 28 });
    const target = path.join(app.dir, action.path);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, bytes);
    if (action.do === 'write') chmodSync(target, action.mode === '100755' ? 0o755 : 0o644);
  }
}

interface Update {
  old: kp.Built;
  next: kp.Built;
  changes: kp.Changes;
}

/** The app born from `old` with its changes, on disk and in memory, and the plan to `next`. */
function update({ old, next, changes }: Update) {
  const at = fx.harness();
  const all: kp.Changes = { ...old.entries, ...changes };
  const entries = Object.fromEntries(Object.entries(all).flatMap(([file, one]) => (one ? [[file, one]] : [])));
  const app = repository(at, 'app', entries);
  const main = commit(at, app);
  const plan = planUpdate({ old, next, app: kp.appTree(old, changes, old.card), mainCard: old.card });
  return { at, app, main, next, plan };
}

/** kit-compare.mjs of the new release on the app as it now stands, with the arguments of check:kit. */
function judged({ at, app, main, next }: Omit<ReturnType<typeof update>, 'plan'>) {
  const released = repository(at, 'release', next.entries);
  const sha = commit(at, released);
  const result = commit(at, app);
  const entry = path.join(released.dir, 'scripts/kit/kit-compare.mjs');
  const args = [entry, '--app', app.gitDir, '--main', main, '--result', result];
  const run = spawnSync(process.execPath, [...args, '--release', released.gitDir, '--commit', sha], {
    cwd: at.base,
    env: at.env,
    encoding: 'utf8',
    timeout: 60_000,
  });
  const lines = run.stdout.split('\n').filter((line) => line !== '' && !line.startsWith('::'));
  return { status: run.status, lines, released, stderr: run.stderr };
}

/** The plan carried out, then the check. */
function applied(made: ReturnType<typeof update>) {
  const released = repository(made.at, 'source', made.next.entries);
  commit(made.at, released);
  carryOut(made.app, released, made.plan.actions);
  return judged(made);
}

const differences = (lines: readonly string[]): string[] => lines.filter((line) => line.startsWith('- '));

function isGreen(verdict: ReturnType<typeof judged>, next: kp.Built): void {
  const count = String(Object.keys(next.data.kitFiles).length);
  expect({ status: verdict.status, first: verdict.lines[0] }, verdict.lines.join('\n') + verdict.stderr).toStrictEqual({
    status: 0,
    first: `check:kit: every kit file is the same as in kit release ${next.tag} (${count} files).`,
  });
}

const script = (name: string) => kit(readFileSync(path.join(ROOT, 'scripts/kit', name), 'utf8'));
const checked = (files: kp.Files = {}): kp.Files => ({
  ...base(),
  'scripts/kit/kit-card.mjs': script('kit-card.mjs'),
  'scripts/kit/kit-compare.mjs': script('kit-compare.mjs'),
  'scripts/kit/kit-merged.mjs': script('kit-merged.mjs'),
  ...files,
});

const P = kp.PACKAGE;
const OWN_BLOCK = `[[IgnoredVulns]]
id = "GHSA-dddd-eeee-ffff"
ignoreUntil = 2027-01-31T00:00:00Z
reason = "Only in our own build."
`;

/** Own files and own additions to all four shared files, with zod raised above both releases. */
const ownWork: kp.Changes = {
  'src/shared/own.ts': 'export const own = 1;\n',
  'docs/own.md': 'ours\n',
  'package.json': fx.plain({
    ...P,
    scripts: { ...P.scripts, 'own:job': 'node own.mjs' },
    dependencies: { ...P.dependencies, zod: '4.9.0' },
    devDependencies: { ...P.devDependencies, own: '^1.0.0' },
  }),
  'pnpm-workspace.yaml': kp.WORKSPACE.replace('allowBuilds:\n', 'allowBuilds:\n  # ours\n  esbuild: false\n'),
  'osv-scanner.toml': `${kp.OSV}\n# ours\n${OWN_BLOCK}`,
  '.github/ruleset.json': kp.ruleset([kp.checkRow('own:check'), ...kp.KIT_ROWS]),
};

/** A release before and after, with one case of every row that gives an action. */
function everyRow(): Update {
  const old = checked({
    'docs/dropped.md': kit('dropped\n'),
    'rails/a/b.mjs': kit('b\n'),
    'docs/freed.md': kit('one\n'),
    'docs/class.md': generated('one\n'),
    'alpha.txt': seed('one\n'),
  });
  const next: kp.Files = {
    ...fx.without(old, 'docs/dropped.md', 'rails/a/b.mjs'),
    'rails/a': kit('a\n'),
    'docs/added.md': kit('added\n'),
    'src/shared/new.ts': seed('new\n'),
    'scripts/runner.sh': { cls: 'kit', text: '#!/bin/sh\n', exec: true },
    'docs/kit-note.md': kit('second\n'),
    'docs/freed.md': seed('two\n'),
    'docs/class.md': kit('two\n'),
    'alpha.txt': kit('two\n'),
    'package.json': shared(
      fx.plain({
        ...P,
        scripts: { ...P.scripts, 'check:flow': 'vite build --mode flow2' },
        dependencies: { ...P.dependencies, zod: '4.7.0' },
      }),
    ),
    'pnpm-workspace.yaml': shared(kp.WORKSPACE.replace('10080', '20160')),
    'osv-scanner.toml': shared(kp.OSV.replace('A reason of the kit.', 'A second reason.')),
    '.github/ruleset.json': shared(kp.ruleset([...kp.KIT_ROWS, kp.checkRow('check:new')])),
  };
  return { old: kp.release(kp.OLD, old), next: kp.release(kp.NEW, next), changes: ownWork };
}

describe('the check after the actions of a plan', () => {
  test('kit-update/AC-48: every row that gives an action, with own files and own additions, is green', () => {
    const made = update(everyRow());

    expect(made.plan.blocks).toStrictEqual([]);
    expect(made.plan.actions.map((action) => [action.do, action.why, action.path])).toStrictEqual([
      ['delete', 'dropped', 'docs/dropped.md'],
      ['delete', 'dropped', 'rails/a/b.mjs'],
      ['text', 'merged', '.github/ruleset.json'],
      ['write', 'replaced', '.kit/classes.json'],
      ['text', 'card', '.kit/owned.json'],
      ['write', 'taken over', 'alpha.txt'],
      ['write', 'added', 'docs/added.md'],
      ['write', 'replaced', 'docs/class.md'],
      ['write', 'now yours', 'docs/freed.md'],
      ['write', 'replaced', 'docs/kit-note.md'],
      ['text', 'merged', 'osv-scanner.toml'],
      ['text', 'merged', 'package.json'],
      ['text', 'merged', 'pnpm-workspace.yaml'],
      ['write', 'added', 'rails/a'],
      ['write', 'added', 'scripts/runner.sh'],
      ['write', 'added', 'src/shared/new.ts'],
    ]);
    isGreen(applied(made), made.next);
    expect(readFileSync(path.join(made.app.dir, 'src/shared/own.ts'), 'utf8')).toBe('export const own = 1;\n');
  });

  test('kit-update/AC-50: the harness is green on a release as it is, and red on one edited file', () => {
    const release = kp.release(kp.OLD, checked());
    const made = update({ old: release, next: release, changes: {} });
    isGreen(judged(made), release);
    writeFileSync(path.join(made.app.dir, 'docs/kit-note.md'), 'mine\n');
    rmSync(path.join(made.at.base, 'release'), { recursive: true });

    const verdict = judged(made);

    expect({ status: verdict.status, differences: differences(verdict.lines) }).toStrictEqual({
      status: 1,
      differences: ['- docs/kit-note.md: edited'],
    });
  });

  const cases = [
    ['edited', 'docs/kit-note.md', {}, {}, 'edited'],
    ['taken', 'docs/new.md', {}, { 'docs/new.md': kit('new\n') }, 'edited'],
    ['taken over', 'alpha.txt', { 'alpha.txt': seed('one\n') }, { 'alpha.txt': kit('two\n') }, 'edited'],
    ['check:kit', 'src/core/own.ts', {}, {}, 'is not from the kit, and src/core/ holds only kit files'],
  ] as const;

  test.each(kp.titled(cases))(
    'kit-update/AC-50: with a block %s and the other actions carried out, the check is red on its path',
    (why, [, file, was, becomes, problem]) => {
      const old = checked(was);
      const next = { ...old, 'docs/other.md': kit('other\n'), ...becomes };
      const changes = { [file]: 'mine\n' };
      const made = update({ old: kp.release(kp.OLD, old), next: kp.release(kp.NEW, next), changes });

      expect(made.plan.blocks.map((block) => [block.path, block.why])).toStrictEqual([[file, why]]);
      const verdict = applied(made);
      expect({ status: verdict.status, differences: differences(verdict.lines) }, verdict.stderr).toStrictEqual({
        status: 1,
        differences: [`- ${file}: ${problem}`],
      });
    },
  );
});

function walk(root: string, rel = ''): string[] {
  return readdirSync(path.join(root, rel), { withFileTypes: true }).flatMap((entry) => {
    const file = rel === '' ? entry.name : `${rel}/${entry.name}`;
    return entry.isDirectory() ? walk(root, file) : [file];
  });
}

/** The bytes and the executable bit of one opened file, so both are of the same one. */
function opened(at: string): { text: Buffer; exec: boolean } {
  const fd = openSync(at, 'r');
  try {
    return { text: readFileSync(fd), exec: (fstatSync(fd).mode & 0o111) !== 0 };
  } finally {
    closeSync(fd);
  }
}

const CLASSES = z.looseObject({ classes: z.record(z.string(), z.enum(['kit', 'seed', 'merged', 'generated'])) });
let real: kp.Files | undefined;

/** The files of the real assembly of this repository with their class; neither the card nor the classes among them. */
function assembled(): kp.Files {
  if (real !== undefined) return real;
  const source = path.join(fx.temporary(), 'assembly');
  assemble(source, { repo: ROOT, tag: 'template-v9.9.9', commit: 'b'.repeat(40) });
  const { classes } = CLASSES.parse(JSON.parse(readFileSync(path.join(source, '.kit/classes.json'), 'utf8')));
  real = Object.fromEntries(
    walk(source)
      .filter((file) => file !== fx.CARD && file !== '.kit/classes.json')
      .map((file) => {
        const cls = classes[file];
        if (cls === undefined) throw new Error(`${file} has no class`);
        return [file, { cls, ...opened(path.join(source, file)) }];
      }),
  );
  return real;
}

const textIn = (files: kp.Files, file: string): string => {
  const found = files[file];
  if (found === undefined) throw new Error(`the assembly has no ${file}`);
  return found.text.toString();
};

/** `from` with `by` in the place of `part`: a case may not change nothing. */
function swapped(from: string, part: string | RegExp, by: string): string {
  const out = from.replace(part, () => by);
  if (out === from) throw new Error(`nothing to swap: ${String(part)}`);
  return out;
}

const PACKAGE = z.looseObject({
  scripts: z.record(z.string(), z.string()),
  dependencies: z.record(z.string(), z.string()),
  devDependencies: z.record(z.string(), z.string()),
});

const withZod = (text: string, zod: string): string => {
  const value = PACKAGE.parse(JSON.parse(text));
  return fx.plain({ ...value, dependencies: { ...value.dependencies, zod } });
};

/** A release before the real one: a kit file changed, one not there yet, one that goes, and older shared files. */
function older(files: kp.Files): kp.Files {
  const workspace = textIn(files, 'pnpm-workspace.yaml');
  return {
    ...fx.without(files, 'docs/golden-path.md'),
    'AGENTS.md': kit('old agents\n'),
    'docs/kit-old.md': kit('goes\n'),
    // Lower than any version that the kit can bring.
    'package.json': shared(withZod(textIn(files, 'package.json'), '0.0.1')),
    'pnpm-workspace.yaml': shared(swapped(workspace, /^#[^\n]*\n/, '')),
    '.github/ruleset.json': shared(
      swapped(textIn(files, '.github/ruleset.json'), / *\{ "context": "image"[^\n]*\n/, ''),
    ),
  };
}

/** One patch above the zod of the assembly, whatever that is. */
const above = (files: kp.Files): string => {
  const { dependencies } = PACKAGE.parse(JSON.parse(textIn(files, 'package.json')));
  return (dependencies['zod'] ?? '').replace(/\d+$/, (patch) => String(Number(patch) + 1));
};

/** The work of the app of AC-48, on the shared files of that older release. */
function realWork(old: kp.Files, zod: string): kp.Changes {
  const value = PACKAGE.parse(JSON.parse(textIn(old, 'package.json')));
  return {
    'src/shared/own.ts': 'export const own = 1;\n',
    'docs/own.md': 'ours\n',
    'package.json': fx.plain({
      ...value,
      scripts: { ...value.scripts, 'own:job': 'node own.mjs' },
      dependencies: { ...value.dependencies, zod },
      devDependencies: { ...value.devDependencies, '@own/thing': '^1.0.0' },
    }),
    'pnpm-workspace.yaml': swapped(
      textIn(old, 'pnpm-workspace.yaml'),
      'allowBuilds:\n',
      'allowBuilds:\n  # ours\n  esbuild: false\n',
    ),
    'osv-scanner.toml': `${textIn(old, 'osv-scanner.toml')}\n# ours\n${OWN_BLOCK}`,
    '.github/ruleset.json': swapped(
      textIn(old, '.github/ruleset.json'),
      '"required_status_checks": [\n',
      '"required_status_checks": [\n          { "context": "own:check", "integration_id": 15368 },\n',
    ),
  };
}

const GENERATED = [
  'db/schema.snapshot.sql',
  'pnpm-lock.yaml',
  'src/api/db/schema.ts',
  'src/core/api/db/schema.ts',
  'src/web/routeTree.gen.ts',
];

describe('the real assembly', () => {
  test('kit-update/AC-47: each generated file but the core schema is named with a command', () => {
    if (!inTemplate(ROOT)) return;
    const files = assembled();
    const found = Object.keys(files).filter((file) => files[file]?.cls === 'generated');
    expect(found.sort()).toStrictEqual(GENERATED);
    // Without one file of db/init/ before, the new release has an action there, so the schema files are asked for too.
    const init = Object.keys(files).find((file) => file.startsWith('db/init/')) ?? '';
    expect(init).not.toBe('');
    const old = kp.release(kp.OLD, fx.without(files, init));
    const next = kp.release(kp.NEW, files);

    const plan = planUpdate({ old, next, app: kp.appTree(old, {}, old.card), mainCard: old.card });

    expect(plan.generated.flatMap((one) => one.files).sort()).toStrictEqual(
      GENERATED.filter((file) => file !== 'src/core/api/db/schema.ts'),
    );
  });

  test('kit-update/AC-49: from an older form of it, an app with own work gets no block and is green', () => {
    if (!inTemplate(ROOT)) return;
    const files = assembled();
    const before = older(files);
    const next = kp.release(kp.NEW, files);
    const made = update({ old: kp.release(kp.OLD, before), next, changes: realWork(before, above(files)) });

    expect(made.plan.blocks).toStrictEqual([]);
    expect(made.plan.actions.filter((action) => action.do === 'delete').map((action) => action.path)).toStrictEqual([
      'docs/kit-old.md',
    ]);
    isGreen(applied(made), next);
    expect(existsSync(path.join(made.app.dir, 'docs/golden-path.md'))).toBe(true);
    const result = PACKAGE.parse(JSON.parse(readFileSync(path.join(made.app.dir, 'package.json'), 'utf8')));
    expect(above(files)).toMatch(/^\d+\.\d+\.\d+$/);
    expect(result.dependencies['zod']).toBe(above(files));
  });
});

/** What kit-merged.mjs says when every advisory of `osv` is read as one that an app added. */
function advisoryLines(files: kp.Files, osv: string): string[] {
  const file = 'osv-scanner.toml';
  const comments = osv.split('\n').filter((line) => line.startsWith('#'));
  const real = (name: string) => (files[name] === undefined ? null : textIn(files, name));
  const found = mergedLines({
    classes: new Map([...Object.entries(files).map(([name, { cls }]) => [name, cls] as const), [file, 'merged']]),
    appMayAdd: new Map([[file, ['IgnoredVulns']]]),
    release: (name) => (name === file ? `${comments.join('\n')}\n` : real(name)),
    result: (name) => (name === file ? osv : real(name)),
  });
  return found.get(file) ?? [];
}

test('kit-update/AC-86: the lists and advisories of the real assembly are in the form that the merge reads', () => {
  if (!inTemplate(ROOT)) return;
  const files = assembled();
  const workspace = textIn(files, 'pnpm-workspace.yaml').split('\n');
  const lists = ['allowBuilds', 'trustPolicyExclude', 'minimumReleaseAgeExclude'];

  const found = lists.map((list) => ({
    bare: `${list}:`,
    lines: workspace.filter((line) => new RegExp(`^["']?${list}["']? *:`).test(line)),
  }));
  const there = found.filter(({ lines }) => lines.length > 0);

  // Each list that is there stands there once and bare. Which ones are there may change with a release.
  expect(there.length).toBeGreaterThan(0);
  expect(there.map(({ lines }) => lines)).toStrictEqual(there.map(({ bare }) => [bare]));
  const osv = textIn(files, 'osv-scanner.toml');
  expect(advisoryLines(files, osv)).toStrictEqual([]);
  // The reader is at work: one more advisory in another form is named.
  expect(advisoryLines(files, `${osv}[[IgnoredVulns]]\nid = GHSA-dddd-eeee-ffff\n`)).toHaveLength(1);
});

test.each(['scripts/kit/kit-plan.mjs', 'scripts/kit/kit-plan-shared.mjs'])(
  'kit-update/AC-83: %s has the level decision-pr by its own entry, and CODEOWNERS names it',
  (file) => {
    if (!inTemplate(ROOT)) return;
    const gates: unknown = JSON.parse(readFileSync(path.join(ROOT, '.claude/gates.json'), 'utf8'));

    const level = pathLevel(file, gates);
    const owned = readFileSync(path.join(ROOT, '.github/CODEOWNERS'), 'utf8')
      .split('\n')
      .filter((line) => !line.startsWith('#'))
      .map((line) => line.split(/\s+/)[0]);

    expect(level.decision).toBe('decision-pr');
    expect(level.sources.decision).toContain(file);
    expect(owned).toContain(`/${file}`);
  },
);
