import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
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

/** Exit 0 and exactly these lines on stdout, in any order. */
function meldt(dir: string, regels: string[]) {
  const uit = preflight(dir);
  expect(uit.status, uit.stderr).toBe(0);
  expect(uit.stdout.split('\n').toSorted()).toEqual([...regels, ''].toSorted());
}

/** Exit 0 and no output at all on stdout. */
function zwijgt(dir: string) {
  const uit = preflight(dir);
  expect(uit.status, uit.stderr).toBe(0);
  expect(uit.stdout).toBe('');
}

/** Exit 1, nothing on stdout and one line with the cause on stderr. */
function weigert(dir: string, oorzaak: RegExp) {
  const uit = preflight(dir);
  expect(uit.status).toBe(1);
  expect(uit.stdout).toBe('');
  expect(uit.stderr.trimEnd().split('\n')).toHaveLength(1);
  expect(uit.stderr).toMatch(oorzaak);
}

const eigenaar = (pad: string) => `${pad}: merge eigenaar`;
const statusregel = (pad: string) => `${pad}: status line of a spec: eigenaar`;
const testWeg = (pad: string) => `deletes a test (${pad}): the owner lands it`;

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
  test('agent-samenvoegen/AC-17: template, an owner path gets one line and a free path none', () => {
    const dir = repo();
    wijzig(dir, { 'src/shared/permissions.ts': INHOUD, 'src/web/x.tsx': INHOUD });

    meldt(dir, [eigenaar('src/shared/permissions.ts')]);
  });

  test('agent-samenvoegen/AC-17: only free paths print nothing and exit 0', () => {
    const dir = repo();
    wijzig(dir, { 'src/web/x.tsx': INHOUD, 'docs/x.md': 'text\n' });

    zwijgt(dir);
  });

  test('agent-samenvoegen/AC-17: renaming a protected path to a free path names only the old path', () => {
    const dir = repo({ 'src/core/x.ts': INHOUD }, { app: true });
    hernoem(dir, 'src/core/x.ts', 'src/x.ts');

    meldt(dir, [eigenaar('src/core/x.ts')]);
  });

  test('agent-samenvoegen/AC-17: a rename is still one with diff.renames off', () => {
    const dir = repo({ 'src/web/x.test.ts': INHOUD }, { app: true });
    git(dir, 'config', 'diff.renames', 'false');
    hernoem(dir, 'src/web/x.test.ts', 'src/web/y.test.ts');

    zwijgt(dir);
  });

  test('agent-samenvoegen/AC-17: a path with a space and a non-ASCII letter is printed as it is', () => {
    const dir = repo({}, { app: true });
    wijzig(dir, { 'src/core/een é.ts': INHOUD });

    meldt(dir, [eigenaar('src/core/een é.ts')]);
  });

  test('agent-samenvoegen/AC-17: the app file of the worktree counts in the path table', () => {
    const app = JSON.stringify({ paden: { 'payments/**': { besluit: 'besluit-pr' } } });
    const dir = repo({ '.claude/gates.app.json': app }, { app: true });
    wijzig(dir, { 'payments/x.ts': INHOUD });

    meldt(dir, [eigenaar('payments/x.ts')]);
  });
});

describe('agent-samenvoegen/AC-17: status line of a spec', () => {
  test('agent-samenvoegen/AC-17: app, a spec with only a text change prints nothing', () => {
    const dir = repo({ 'docs/specs/x.md': spec('voorstel') }, { app: true });
    wijzig(dir, { 'docs/specs/x.md': spec('voorstel', 'Another text.') });

    zwijgt(dir);
  });

  test('agent-samenvoegen/AC-17: app, a spec with a status change gets the status line', () => {
    const dir = repo({ 'docs/specs/x.md': spec('voorstel') }, { app: true });
    wijzig(dir, { 'docs/specs/x.md': spec('goedgekeurd') });

    meldt(dir, [statusregel('docs/specs/x.md')]);
  });

  test('agent-samenvoegen/AC-17: template, a status change gets both the owner line and the status line', () => {
    const pad = 'docs/template/specs/x.md';
    const dir = repo({ [pad]: spec('voorstel') });
    wijzig(dir, { [pad]: spec('approved') });

    meldt(dir, [eigenaar(pad), statusregel(pad)]);
  });

  test.each([
    ['added', false],
    ['deleted', true],
  ])('agent-samenvoegen/AC-17: a spec that is %s gets the status line', (_naam, weg) => {
    const dir = repo(weg ? { 'docs/specs/x.md': spec('voorstel') } : {}, { app: true });
    if (weg) verwijder(dir, 'docs/specs/x.md');
    else wijzig(dir, { 'docs/specs/x.md': spec('voorstel') });

    meldt(dir, [statusregel('docs/specs/x.md')]);
  });

  test('agent-samenvoegen/AC-17: a spec moved out of the spec folder is named by its new path', () => {
    const dir = repo({ 'docs/specs/x.md': spec('voorstel') }, { app: true });
    hernoem(dir, 'docs/specs/x.md', 'docs/notes/x.md');

    meldt(dir, [statusregel('docs/notes/x.md')]);
  });

  test('agent-samenvoegen/AC-17: a renamed spec with a status change is named by its new path', () => {
    const dir = repo({ 'docs/specs/x.md': spec('voorstel') }, { app: true });
    git(dir, 'mv', 'docs/specs/x.md', 'docs/specs/y.md');
    wijzig(dir, { 'docs/specs/y.md': spec('goedgekeurd') });

    meldt(dir, [statusregel('docs/specs/y.md')]);
  });

  test('agent-samenvoegen/AC-17: a spec renamed within the spec folder without a change prints nothing', () => {
    const dir = repo({ 'docs/specs/x.md': spec('voorstel') }, { app: true });
    hernoem(dir, 'docs/specs/x.md', 'docs/specs/y.md');

    zwijgt(dir);
  });

  test('agent-samenvoegen/AC-17: a binary change of a spec (no patch) counts as touched', () => {
    const dir = repo({ 'docs/specs/x.md': spec('voorstel') }, { app: true });
    wijzig(dir, { 'docs/specs/x.md': `${spec('voorstel')}\u0000\n` });

    meldt(dir, [statusregel('docs/specs/x.md')]);
  });

  test('agent-samenvoegen/AC-17: an external diff program is not used', () => {
    const dir = repo({ 'docs/specs/x.md': spec('voorstel') }, { app: true });
    git(dir, 'config', 'diff.external', 'true');
    wijzig(dir, { 'docs/specs/x.md': spec('goedgekeurd') });

    meldt(dir, [statusregel('docs/specs/x.md')]);
  });
});

describe('agent-samenvoegen/AC-17: hard refusals', () => {
  test('agent-samenvoegen/AC-17: a deleted test', () => {
    const dir = repo({ 'src/web/x.test.ts': INHOUD }, { app: true });
    verwijder(dir, 'src/web/x.test.ts');

    meldt(dir, [testWeg('src/web/x.test.ts')]);
  });

  test('agent-samenvoegen/AC-17: a test renamed to a non-test names the old path', () => {
    const dir = repo({ 'src/web/x.test.ts': INHOUD }, { app: true });
    hernoem(dir, 'src/web/x.test.ts', 'src/web/x.ts');

    meldt(dir, [testWeg('src/web/x.test.ts')]);
  });

  test('agent-samenvoegen/AC-17: a workflow gives the owner line and the reason of AC-14', () => {
    const dir = repo({}, { app: true });
    wijzig(dir, { '.github/workflows/x.yml': 'on: push\n' });

    meldt(dir, [
      eigenaar('.github/workflows/x.yml'),
      'changes settings, hooks or workflows (.github/workflows/x.yml): the owner lands it',
    ]);
  });

  test('agent-samenvoegen/AC-17: the floor list is that of origin/main, not of the worktree or the merge base', () => {
    const dir = repo({ [VLOER_TEST]: INHOUD }, { app: true, vloer: 'not json' });
    wijzig(dir, { [VLOER_TEST]: `${INHOUD}// changed\n` });
    git(dir, 'switch', '-q', '-c', 'hoofd', 'refs/remotes/origin/main');
    wijzig(dir, { '.kit/floor.json': VLOER });
    git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    git(dir, 'switch', '-q', 'werk');

    meldt(dir, [`touches a floor file (${VLOER_TEST}): the owner lands it`]);
  });

  test.each([
    ['missing', null],
    ['not JSON', 'not json'],
    ['of the wrong shape', '{"outcomes":"x"}'],
  ])('agent-samenvoegen/AC-17: a floor list that is %s gives the unreadable reason', (_naam, vloer) => {
    const dir = repo({}, { app: true, vloer });
    wijzig(dir, { 'src/web/x.tsx': INHOUD });

    meldt(dir, [UNREADABLE]);
  });
});

describe('agent-samenvoegen/AC-17: what counts as a change', () => {
  test('agent-samenvoegen/AC-17: uncommitted, staged and untracked files do not count', () => {
    const dir = repo({ 'src/core/x.ts': INHOUD, 'src/core/y.ts': INHOUD }, { app: true });
    wijzig(dir, { 'src/web/x.tsx': INHOUD });
    schrijf(dir, { 'src/core/x.ts': 'changed\n', 'src/core/y.ts': 'staged\n', 'src/core/new.ts': INHOUD });
    git(dir, 'add', 'src/core/y.ts');

    zwijgt(dir);
  });

  test('agent-samenvoegen/AC-17: changes on origin/main after the merge base do not count', () => {
    const dir = repo({}, { app: true });
    wijzig(dir, { 'src/web/x.tsx': INHOUD });
    git(dir, 'switch', '-q', '-c', 'hoofd', 'refs/remotes/origin/main');
    wijzig(dir, { 'src/core/x.ts': INHOUD });
    git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    git(dir, 'switch', '-q', 'werk');

    zwijgt(dir);
  });

  test.each([
    ['mode niet-kritiek', {}],
    ['mode eigenaar', { merge: 'eigenaar' }],
    ['no floor list', { vloer: null }],
  ])('agent-samenvoegen/AC-17: a branch without changes prints nothing (%s)', (_naam, opzet) => {
    zwijgt(repo({}, opzet));
  });

  test('agent-samenvoegen/AC-17: it writes nothing in the worktree', () => {
    const dir = repo({}, { app: true });
    wijzig(dir, { 'src/core/x.ts': INHOUD });

    meldt(dir, [eigenaar('src/core/x.ts')]);
    expect(git(dir, 'status', '--porcelain', '--ignored')).toBe('');
  });
});

describe('agent-samenvoegen/AC-17: mode', () => {
  test.each([
    ['eigenaar', { merge: 'eigenaar' }],
    ['missing', { merge: null }],
    ['eigenaar, without a floor list', { merge: 'eigenaar', vloer: null }],
  ])('agent-samenvoegen/AC-17: mode %s gives only merge eigenaar (modus)', (_naam, opzet) => {
    const dir = repo({ 'src/web/x.test.ts': INHOUD, 'docs/specs/x.md': spec('voorstel') }, opzet);
    verwijder(dir, 'src/web/x.test.ts');
    wijzig(dir, { 'docs/specs/x.md': spec('goedgekeurd'), '.github/x.yml': 'x\n' });

    meldt(dir, ['merge eigenaar (modus)']);
  });
});

describe('agent-samenvoegen/AC-17: errors', () => {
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
