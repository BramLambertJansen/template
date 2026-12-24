import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { spawnSync } from 'node:child_process';
import { declaresGrowth } from '../../scripts/kit/budget.mjs';
import { GIT_ENV } from '../support/git-env.ts';
import { draai, git, nieuweMap, ROOT, schrijf } from './app-padtabel-fixture';

// Spec agent-samenvoegen/AC-17: `node scripts/kit/pr-preflight.mjs` runs in a fixture repository (cwd) with its own
// path table (derived from the real one), the real floor list and a `refs/remotes/origin/main` ref. Without
// `onderhoud` the fixture is an app, where tests and `docs/specs/` are free, so a case shows exactly one kind of line.
const SCRIPT = path.join(ROOT, 'scripts/kit/pr-preflight.mjs');
const VLOER = readFileSync(path.join(ROOT, '.kit/floor.json'), 'utf8');
const VLOER_TEST = 'test/security/ownership.int.test.ts';
const UNREADABLE = 'the files of the PR or the floor list on main cannot be read: the owner lands it';
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

type Opzet = { app?: boolean; merge?: string | null; vloer?: string | null };

function gatesTekst({ app = false, merge = 'niet-kritiek' }: Opzet): string {
  const ruw: unknown = JSON.parse(readFileSync(path.join(ROOT, '.claude/gates.json'), 'utf8'));
  if (typeof ruw !== 'object' || ruw === null) throw new Error('gates.json is not an object');
  const rest = Object.fromEntries(Object.entries(ruw).filter(([sleutel]) => !['onderhoud', 'merge'].includes(sleutel)));
  return JSON.stringify({
    ...rest,
    ...(app ? {} : { onderhoud: { repository: 'BramLambertJansen/template' } }),
    ...(merge === null ? {} : { merge }),
  });
}

function commit(dir: string, boodschap: string) {
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '--allow-empty', '-m', boodschap);
}

/** A repo on branch `werk` with `basis` committed and `origin/main` on that commit. */
function repo(basis: Record<string, string> = {}, opzet: Opzet = {}): string {
  const dir = nieuweMap('pr-preflight-', dirs);
  const vloer = opzet.vloer === undefined ? VLOER : opzet.vloer;
  git(dir, 'init', '-q', '-b', 'werk');
  schrijf(dir, {
    '.claude/gates.json': gatesTekst(opzet),
    ...(vloer === null ? {} : { '.kit/floor.json': vloer }),
    ...basis,
  });
  commit(dir, 'basis');
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return dir;
}

function wijzig(dir: string, files: Record<string, string>) {
  schrijf(dir, files);
  commit(dir, 'wijziging');
}

function hernoem(dir: string, van: string, naar: string) {
  schrijf(dir, { [path.join(path.dirname(naar), '.houvast')]: '' });
  git(dir, 'mv', van, naar);
  rmSync(path.join(dir, path.dirname(naar), '.houvast'));
  commit(dir, 'hernoemd');
}

function verwijder(dir: string, bestand: string) {
  git(dir, 'rm', '-q', bestand);
  commit(dir, 'weg');
}

const preflight = (dir: string) => draai(dir, [process.execPath, SCRIPT]);

// minimum-route/AC-3: without an argument this line follows, when there is something to land in mode `niet-kritiek`.
const ROUTE_UNKNOWN = 'on route ultra the owner lands it';

/** Exit 0 and exactly these lines on stdout, in this order, with the route line where AC-3 adds it. */
function meldt(dir: string, regels: string[]) {
  const uit = preflight(dir);
  expect(uit.status, uit.stderr).toBe(0);
  const zonder = regels[0] === NIETS || regels[0] === 'lands: the owner (mode)';
  expect(uit.stdout).toBe(`${[...regels, ...(zonder ? [] : [ROUTE_UNKNOWN])].join('\n')}\n`);
}

/** Exit 1, nothing on stdout and one line with the cause on stderr. */
function weigert(dir: string, oorzaak: RegExp) {
  const uit = preflight(dir);
  expect(uit.status).toBe(1);
  expect(uit.stdout).toBe('');
  expect(uit.stderr.trimEnd().split('\n')).toHaveLength(1);
  expect(uit.stderr).toMatch(oorzaak);
}

const NIETS = 'lands: nothing to land (no committed changes against origin/main)';
const vanEigenaar = (m: number, n: number) => `lands: the owner (${String(m)} of ${String(n)} changed files)`;
const vanHoofdsessie = (n: number) => `lands: the main session (${String(n)} changed files, none for the owner)`;
const eigenaar = (pad: string) => `owner path: ${pad}`;
const statusregel = (pad: string) => `spec status line: ${pad}`;
const testWeg = (pad: string) => `deletes a test (${pad}): the owner lands it`;
const instellingen = (pad: string) => `changes settings, hooks or workflows (${pad}): the owner lands it`;

const INHOUD = Array.from({ length: 12 }, (_, i) => `export const regel${String(i)} = ${String(i)};`).join('\n') + '\n';
const spec = (status: string, tekst = 'The first text.') =>
  `---\nstatus: ${status}\nnamespace: x\n---\n\n# X\n\n## Goal\n\n${tekst}\n\n## Scope\n\nOne.\nTwo.\nThree.\n`;

describe('agent-samenvoegen/AC-17: command', () => {
  test('agent-samenvoegen/AC-17: package.json has the script pr:preflight', () => {
    const pakket: unknown = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

    expect(pakket).toMatchObject({ scripts: { 'pr:preflight': 'node scripts/kit/pr-preflight.mjs' } });
  });
});

describe('agent-samenvoegen/AC-17: owner paths', () => {
  test('agent-samenvoegen/AC-17: template, an owner path next to a free path', () => {
    const dir = repo();
    wijzig(dir, { 'src/shared/permissions.ts': INHOUD, 'src/web/x.tsx': INHOUD });

    meldt(dir, [vanEigenaar(1, 2), eigenaar('src/shared/permissions.ts')]);
  });

  test('agent-samenvoegen/AC-17: only free paths land by the main session and exit 0', () => {
    const dir = repo();
    wijzig(dir, { 'src/web/x.tsx': INHOUD, 'docs/x.md': 'text\n' });

    meldt(dir, [vanHoofdsessie(2)]);
  });

  test('agent-samenvoegen/AC-17: renaming a protected path to a free path names only the old path', () => {
    const dir = repo({ 'src/core/x.ts': INHOUD }, { app: true });
    hernoem(dir, 'src/core/x.ts', 'src/x.ts');

    meldt(dir, [vanEigenaar(1, 1), eigenaar('src/core/x.ts')]);
  });

  test('agent-samenvoegen/AC-17: a rename between two owner paths is one owner file with a line per path', () => {
    const dir = repo({ 'src/core/a.ts': INHOUD }, { app: true });
    hernoem(dir, 'src/core/a.ts', 'src/core/b.ts');

    meldt(dir, [vanEigenaar(1, 1), eigenaar('src/core/a.ts'), eigenaar('src/core/b.ts')]);
  });

  test('agent-samenvoegen/AC-17: a rename is counted as one item, also with diff.renames off', () => {
    const dir = repo({ 'src/web/x.test.ts': INHOUD }, { app: true });
    git(dir, 'config', 'diff.renames', 'false');
    hernoem(dir, 'src/web/x.test.ts', 'src/web/y.test.ts');

    meldt(dir, [vanHoofdsessie(1)]);
  });

  test('agent-samenvoegen/AC-17: a path with a space and a non-ASCII letter is printed as it is', () => {
    const dir = repo({}, { app: true });
    wijzig(dir, { 'src/core/een é.ts': INHOUD });

    meldt(dir, [vanEigenaar(1, 1), eigenaar('src/core/een é.ts')]);
  });

  test('agent-samenvoegen/AC-17: the app file of the worktree counts in the path table', () => {
    const app = JSON.stringify({ paden: { 'payments/**': { besluit: 'besluit-pr' } } });
    const dir = repo({ '.claude/gates.app.json': app }, { app: true });
    wijzig(dir, { 'payments/x.ts': INHOUD });

    meldt(dir, [vanEigenaar(1, 1), eigenaar('payments/x.ts')]);
  });
});

describe('agent-samenvoegen/AC-17: status line of a spec', () => {
  test('agent-samenvoegen/AC-17: app, a spec with only a text change lands by the main session', () => {
    const dir = repo({ 'docs/specs/x.md': spec('voorstel') }, { app: true });
    wijzig(dir, { 'docs/specs/x.md': spec('voorstel', 'Another text.') });

    meldt(dir, [vanHoofdsessie(1)]);
  });

  test('agent-samenvoegen/AC-17: app, a spec with a status change gets the status line', () => {
    const dir = repo({ 'docs/specs/x.md': spec('voorstel') }, { app: true });
    wijzig(dir, { 'docs/specs/x.md': spec('goedgekeurd') });

    meldt(dir, [vanEigenaar(1, 1), statusregel('docs/specs/x.md')]);
  });

  test('agent-samenvoegen/AC-17: template, a status change gets the owner path and the status line, counted once', () => {
    const pad = 'docs/template/specs/x.md';
    const dir = repo({ [pad]: spec('voorstel') });
    wijzig(dir, { [pad]: spec('approved') });

    meldt(dir, [vanEigenaar(1, 1), eigenaar(pad), statusregel(pad)]);
  });

  test.each([
    ['added', false],
    ['deleted', true],
  ])('agent-samenvoegen/AC-17: a spec that is %s gets the status line', (_naam, weg) => {
    const dir = repo(weg ? { 'docs/specs/x.md': spec('voorstel') } : {}, { app: true });
    if (weg) verwijder(dir, 'docs/specs/x.md');
    else wijzig(dir, { 'docs/specs/x.md': spec('voorstel') });

    meldt(dir, [vanEigenaar(1, 1), statusregel('docs/specs/x.md')]);
  });

  test('agent-samenvoegen/AC-17: a spec moved out of the spec folder is named by its new path', () => {
    const dir = repo({ 'docs/specs/x.md': spec('voorstel') }, { app: true });
    hernoem(dir, 'docs/specs/x.md', 'docs/notes/x.md');

    meldt(dir, [vanEigenaar(1, 1), statusregel('docs/notes/x.md')]);
  });

  test('agent-samenvoegen/AC-17: a renamed spec with a status change is named by its new path', () => {
    const dir = repo({ 'docs/specs/x.md': spec('voorstel') }, { app: true });
    git(dir, 'mv', 'docs/specs/x.md', 'docs/specs/y.md');
    wijzig(dir, { 'docs/specs/y.md': spec('goedgekeurd') });

    meldt(dir, [vanEigenaar(1, 1), statusregel('docs/specs/y.md')]);
  });

  test('agent-samenvoegen/AC-17: a spec renamed within the spec folder without a change lands by the main session', () => {
    const dir = repo({ 'docs/specs/x.md': spec('voorstel') }, { app: true });
    hernoem(dir, 'docs/specs/x.md', 'docs/specs/y.md');

    meldt(dir, [vanHoofdsessie(1)]);
  });

  test('agent-samenvoegen/AC-17: a binary change of a spec (no patch) counts as touched', () => {
    const dir = repo({ 'docs/specs/x.md': spec('voorstel') }, { app: true });
    wijzig(dir, { 'docs/specs/x.md': `${spec('voorstel')}\u0000\n` });

    meldt(dir, [vanEigenaar(1, 1), statusregel('docs/specs/x.md')]);
  });

  test('agent-samenvoegen/AC-17: an external diff program is not used', () => {
    const dir = repo({ 'docs/specs/x.md': spec('voorstel') }, { app: true });
    git(dir, 'config', 'diff.external', 'true');
    wijzig(dir, { 'docs/specs/x.md': spec('goedgekeurd') });

    meldt(dir, [vanEigenaar(1, 1), statusregel('docs/specs/x.md')]);
  });
});

describe('agent-samenvoegen/AC-17: hard refusals', () => {
  test('agent-samenvoegen/AC-17: a deleted test', () => {
    const dir = repo({ 'src/web/x.test.ts': INHOUD }, { app: true });
    verwijder(dir, 'src/web/x.test.ts');

    meldt(dir, [vanEigenaar(1, 1), testWeg('src/web/x.test.ts')]);
  });

  test('agent-samenvoegen/AC-17: a test renamed to a non-test names the old path', () => {
    const dir = repo({ 'src/web/x.test.ts': INHOUD }, { app: true });
    hernoem(dir, 'src/web/x.test.ts', 'src/web/x.ts');

    meldt(dir, [vanEigenaar(1, 1), testWeg('src/web/x.test.ts')]);
  });

  test('agent-samenvoegen/AC-17: a workflow gives the owner path and the reason of AC-14', () => {
    const dir = repo({}, { app: true });
    wijzig(dir, { '.github/workflows/x.yml': 'on: push\n' });

    meldt(dir, [vanEigenaar(1, 1), eigenaar('.github/workflows/x.yml'), instellingen('.github/workflows/x.yml')]);
  });

  test('agent-samenvoegen/AC-17: the floor list is that of origin/main, not of the worktree or the merge base', () => {
    const dir = repo({ [VLOER_TEST]: INHOUD }, { app: true, vloer: 'not json' });
    wijzig(dir, { [VLOER_TEST]: `${INHOUD}// changed\n` });
    git(dir, 'switch', '-q', '-c', 'hoofd', 'refs/remotes/origin/main');
    wijzig(dir, { '.kit/floor.json': VLOER });
    git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    git(dir, 'switch', '-q', 'werk');

    meldt(dir, [vanEigenaar(1, 1), `touches a floor file (${VLOER_TEST}): the owner lands it`]);
  });

  test.each([
    ['missing', null],
    ['not JSON', 'not json'],
    ['of the wrong shape', '{"outcomes":"x"}'],
  ])('agent-samenvoegen/AC-17: a floor list that is %s makes every item an owner file', (_naam, vloer) => {
    const dir = repo({}, { app: true, vloer });
    wijzig(dir, { 'src/web/x.tsx': INHOUD, 'docs/x.md': 'text\n' });

    meldt(dir, [vanEigenaar(2, 2), UNREADABLE]);
  });
});

describe('agent-samenvoegen/AC-17: what counts as a change', () => {
  test('agent-samenvoegen/AC-17: uncommitted, staged and untracked files do not count', () => {
    const dir = repo({ 'src/core/x.ts': INHOUD, 'src/core/y.ts': INHOUD }, { app: true });
    wijzig(dir, { 'src/web/x.tsx': INHOUD });
    schrijf(dir, { 'src/core/x.ts': 'changed\n', 'src/core/y.ts': 'staged\n', 'src/core/new.ts': INHOUD });
    git(dir, 'add', 'src/core/y.ts');

    meldt(dir, [vanHoofdsessie(1)]);
  });

  test('agent-samenvoegen/AC-17: changes on origin/main after the merge base do not count', () => {
    const dir = repo({}, { app: true });
    wijzig(dir, { 'src/web/x.tsx': INHOUD });
    git(dir, 'switch', '-q', '-c', 'hoofd', 'refs/remotes/origin/main');
    wijzig(dir, { 'src/core/x.ts': INHOUD });
    git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    git(dir, 'switch', '-q', 'werk');

    meldt(dir, [vanHoofdsessie(1)]);
  });

  test.each([
    ['mode niet-kritiek', {}],
    ['mode eigenaar', { merge: 'eigenaar' }],
    ['no floor list', { vloer: null }],
  ])('agent-samenvoegen/AC-17: a branch without changes has nothing to land (%s)', (_naam, opzet) => {
    meldt(repo({}, opzet), [NIETS]);
  });

  test('agent-samenvoegen/AC-17: it writes nothing in the worktree', () => {
    const dir = repo({}, { app: true });
    wijzig(dir, { 'src/core/x.ts': INHOUD });

    meldt(dir, [vanEigenaar(1, 1), eigenaar('src/core/x.ts')]);
    expect(git(dir, 'status', '--porcelain', '--ignored')).toBe('');
  });
});

describe('agent-samenvoegen/AC-17: mode', () => {
  test.each([
    ['eigenaar', { merge: 'eigenaar' }],
    ['missing', { merge: null }],
    ['eigenaar, without a floor list', { merge: 'eigenaar', vloer: null }],
  ])('agent-samenvoegen/AC-17: mode %s gives only the mode conclusion', (_naam, opzet) => {
    const dir = repo({ 'src/web/x.test.ts': INHOUD, 'docs/specs/x.md': spec('voorstel') }, opzet);
    verwijder(dir, 'src/web/x.test.ts');
    wijzig(dir, { 'docs/specs/x.md': spec('goedgekeurd'), '.github/x.yml': 'x\n' });

    meldt(dir, ['lands: the owner (mode)']);
  });
});

describe('agent-samenvoegen/AC-17: conclusion and split', () => {
  test('agent-samenvoegen/AC-17: a mixed branch gives the counts, every group in order and the rest', () => {
    const dir = repo({ 'docs/specs/x.md': spec('voorstel'), 'src/web/x.test.ts': INHOUD }, { app: true });
    git(dir, 'rm', '-q', 'src/web/x.test.ts');
    wijzig(dir, {
      '.github/workflows/x.yml': 'on: push\n',
      'docs/specs/x.md': spec('goedgekeurd'),
      'src/core/x.ts': 'export const core = true;\n',
      'src/web/a.tsx': 'export const a = 1;\n',
      'src/web/b.tsx': 'export const b = 2;\n',
    });

    meldt(dir, [
      vanEigenaar(4, 6),
      eigenaar('.github/workflows/x.yml'),
      eigenaar('src/core/x.ts'),
      statusregel('docs/specs/x.md'),
      testWeg('src/web/x.test.ts'),
      instellingen('.github/workflows/x.yml'),
    ]);
  });

  test('agent-samenvoegen/AC-17: one file with several reasons is counted once', () => {
    const pad = '.claude/x.test.mjs';
    const dir = repo({ [pad]: INHOUD }, { app: true });
    git(dir, 'rm', '-q', pad);
    wijzig(dir, { 'src/web/a.tsx': 'export const a = 1;\n' });

    meldt(dir, [vanEigenaar(1, 2), eigenaar(pad), testWeg(pad), instellingen(pad)]);
  });
});

describe('agent-samenvoegen/AC-17: errors', () => {
  test.each([
    ['the list of files (a rename with a change)', 'docs/specs/y.md'],
    ['the patch of a spec', 'docs/specs/x.md'],
  ])('agent-samenvoegen/AC-17: a git diff that fails on %s: exit 1 with the cause', (_naam, naar) => {
    const dir = repo({ 'docs/specs/x.md': spec('voorstel') }, { app: true });
    const blob = git(dir, 'rev-parse', 'HEAD:docs/specs/x.md');
    if (naar !== 'docs/specs/x.md') git(dir, 'mv', 'docs/specs/x.md', naar);
    wijzig(dir, { [naar]: spec('goedgekeurd') });
    rmSync(path.join(dir, '.git/objects', blob.slice(0, 2), blob.slice(2)));

    weigert(dir, /git diff/);
  });

  test('agent-samenvoegen/AC-17: without origin/main it exits 1 with the cause', () => {
    const dir = repo();
    git(dir, 'update-ref', '-d', 'refs/remotes/origin/main');

    weigert(dir, /origin\/main/);
  });

  test('agent-samenvoegen/AC-17: a local branch named origin/main does not count as the remote ref', () => {
    const dir = repo();
    git(dir, 'update-ref', '-d', 'refs/remotes/origin/main');
    git(dir, 'branch', 'origin/main');

    weigert(dir, /origin\/main/);
  });

  test('agent-samenvoegen/AC-17: without a merge base it exits 1 with the cause', () => {
    const dir = repo();
    git(dir, 'switch', '-q', '--orphan', 'los');
    wijzig(dir, { '.claude/gates.json': gatesTekst({}), '.kit/floor.json': VLOER });

    weigert(dir, /merge base/i);
  });

  test.each([
    ['gates.json is not JSON', { '.claude/gates.json': '{' }, /gates\.json/],
    ['gates.app.json is not JSON', { '.claude/gates.app.json': '{' }, /gates\.app\.json/],
    ['the path table has no paden', { '.claude/gates.json': '{"merge":"niet-kritiek"}' }, /gates\.json|paden/],
  ])('agent-samenvoegen/AC-17: %s: exit 1 with the cause', (_naam, files, oorzaak) => {
    const dir = repo();
    wijzig(dir, { 'src/web/x.tsx': INHOUD });
    schrijf(dir, files);

    weigert(dir, oorzaak);
  });

  test('agent-samenvoegen/AC-17: without gates.json it exits 1 with the cause', () => {
    const dir = repo();
    wijzig(dir, { 'src/web/x.tsx': INHOUD });
    rmSync(path.join(dir, '.claude/gates.json'));

    weigert(dir, /gates\.json/);
  });
});

// budget-per-pr/AC-7: preflight adds the growth and agent lines of the committed head.
const MANIFEST = { '.kit/starter.json': '{"files":[],"rootFiles":[],"trees":[]}' };
const agentFile = (model: string) => ({ '.claude/agents/quartz.md': `---\nmodel: ${model}\neffort: low\n---\n` });

/** Preflight with an explicit environment: nothing of the CI job around this test. */
function explicit(dir: string) {
  return spawnSync(process.execPath, [SCRIPT], {
    cwd: dir,
    encoding: 'utf8',
    env: { ...GIT_ENV, PATH: process.env['PATH'] ?? '/usr/bin:/bin', HOME: dir, CLAUDECODE: '' },
  });
}

const GROWTH = /^check:budget: (notice: )?factory grows by 10 bytes, 1 files; /m;
const TEN = { 'scripts/new.mjs': 'x'.repeat(10) };
const LANDING = [vanEigenaar(1, 1), eigenaar('scripts/new.mjs'), ROUTE_UNKNOWN];

/** The stdout lines of a template fixture whose only change is `scripts/new.mjs`: landing lines come first. */
function landingFirst(stdout: string): string[] {
  const lines = stdout.trimEnd().split('\n');
  expect(lines[0]).toMatch(/^lands: /);
  return lines;
}

describe('budget-per-pr/AC-7: preflight prints the growth of the committed head', () => {
  test('budget-per-pr/AC-7: the growth line follows the landing lines and declares nothing itself', () => {
    const dir = repo(MANIFEST);
    wijzig(dir, TEN);

    const result = explicit(dir);

    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toMatch(GROWTH);
    const lines = landingFirst(result.stdout);
    const first = lines.findIndex((line) => line.startsWith('check:budget: '));
    expect(lines.slice(first).every((line) => line.startsWith('check:budget: '))).toBe(true);
    expect(result.stdout).toContain('scripts/new.mjs');
    expect(declaresGrowth(result.stdout)).toBe(false);
  });

  test('budget-per-pr/AC-7: a raised agent is printed', () => {
    const dir = repo({ ...MANIFEST, ...agentFile('sonnet') });
    wijzig(dir, agentFile('opus'));

    expect(explicit(dir).stdout).toMatch(/^check:budget: (notice: )?quartz: model sonnet -> opus$/m);
  });

  test('budget-per-pr/AC-7: uncommitted and staged files are not measured', () => {
    const dir = repo(MANIFEST);
    wijzig(dir, TEN);
    schrijf(dir, { 'scripts/staged.mjs': 'x'.repeat(100), 'scripts/new.mjs': 'x'.repeat(50) });
    git(dir, 'add', 'scripts/staged.mjs');

    const result = explicit(dir);

    expect(result.stdout).toMatch(GROWTH);
    expect(result.stdout).not.toContain('scripts/staged.mjs');
  });

  test.each([
    ['missing', {}],
    ['not JSON', { '.kit/starter.json': '{\n  not json\n}\n' }],
  ])('budget-per-pr/AC-7: a manifest that is %s: one line on stderr, same conclusion and exit 0', (_name, basis) => {
    const dir = repo(basis);
    wijzig(dir, TEN);

    const result = explicit(dir);

    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toBe(`${LANDING.join('\n')}\n`);
    expect(result.stderr.trimEnd().split('\n')).toHaveLength(1);
    expect(result.stderr).not.toBe('');
    expect(result.stderr).not.toContain('not implemented');
  });

  test('budget-per-pr/AC-7: when preflight itself fails, nothing is measured', () => {
    const dir = repo(MANIFEST);
    wijzig(dir, TEN);
    schrijf(dir, { '.claude/gates.json': '{' });

    const result = explicit(dir);

    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr.trimEnd().split('\n')).toHaveLength(1);
    expect(result.stderr).toMatch(/gates\.json/);
  });
});

// Two skills that the manifest lists: `a` grows from the base, `b` shrinks; the factory does not grow.
const skillMd = (body: number) => `---\nname: x\ndescription: one\n---\n${'w '.repeat(body)}\n`;
const SKILL_A = '.claude/skills/a/SKILL.md';
const SKILL_B = '.claude/skills/b/SKILL.md';
const SKILL_MANIFEST = {
  '.kit/starter.json': JSON.stringify({ files: [SKILL_A, SKILL_B], rootFiles: [], trees: [] }),
};

/** The `check:budget:` lines of preflight on a commit that grows `a` and shrinks `b`. */
function skillLines(): string[] {
  const dir = repo({ ...SKILL_MANIFEST, [SKILL_A]: skillMd(10), [SKILL_B]: skillMd(10) });
  wijzig(dir, { [SKILL_A]: skillMd(30), [SKILL_B]: skillMd(5) });
  const result = explicit(dir);
  expect(result.status, result.stderr).toBe(0);
  return result.stdout.split('\n').filter((line) => line.startsWith('check:budget: '));
}

// Six words of frontmatter around the body: ---, name:, x, description:, one, ---.
const GROWING = 'check:budget: notice: skill a: 16 -> 36 words';

describe('skill-size-credit/AC-9: preflight and the skill rows', () => {
  test('skill-size-credit/AC-9: the growing row of the committed head is printed, the shrinking one is not', () => {
    const lines = skillLines();

    expect(lines).toContain(GROWING);
    expect(lines.filter((line) => line.includes('skill b:'))).toStrictEqual([]);
  });
});

describe('budget-per-pr/AC-7: preflight prints a growing skill', () => {
  test('budget-per-pr/AC-7: the growing skill line follows the landing lines and declares nothing itself', () => {
    const lines = skillLines();

    expect(lines).toContain(GROWING);
    expect(declaresGrowth(lines.join('\n'))).toBe(false);
  });
});
