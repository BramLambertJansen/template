import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { hardReasons, landReasons, reviewReasons } from '../../scripts/kit/pr-merge.mjs';
import { branchOf, packageNames, branchSlug } from '../../scripts/kit/reviewpakket.mjs';
import { fresh } from '../rails/padtabel-kit';

// Spec agent-samenvoegen AC-14 (hard refusals), AC-15 (head check, lesson #1517) and AC-16 (landRedenen), with the edge
// rows for them. Fake API like test/scripts/pr-merge-owner-path.test.ts.
const REPO = 'BramLambertJansen/template';
const HEAD = 'a'.repeat(40);
const MAIN = 'b'.repeat(40);
const ACTIONS = 15368;
const REQUIRED = ['gate:fast', 'check-core'];
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64');

const FLOOR: unknown = JSON.parse(readFileSync(path.join(import.meta.dirname, '../../.kit/floor.json'), 'utf8'));
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const floorFile = (): string => {
  const outcomes = isRecord(FLOOR) ? FLOOR['outcomes'] : undefined;
  for (const list of isRecord(outcomes) ? Object.values(outcomes) : []) {
    const first: unknown = Array.isArray(list) ? list[0] : undefined;
    const file = isRecord(first) ? first['file'] : undefined;
    if (typeof file === 'string') return file;
  }
  throw new Error('no floor file in .kit/floor.json');
};
const FLOOR_TEST = floorFile();
const BROKEN: unknown = { ...(isRecord(FLOOR) ? FLOOR : {}), outcomes: 'not an object' };

const UNREADABLE = 'the files of the PR or the floor list on main cannot be read: the owner lands it';
const floorReason = (paths: string) => `touches a floor file (${paths}): the owner lands it`;
const testReason = (paths: string) => `deletes a test (${paths}): the owner lands it`;
const hookReason = (paths: string) => `changes settings, hooks or workflows (${paths}): the owner lands it`;
const pathReason = (paths: string) => `touches a protected path (${paths}): the owner lands it`;
const update = (filename: string, extra: Record<string, unknown> = {}) => ({ filename, status: 'modified', ...extra });
const hard = (files: unknown[] | null, floor: unknown = FLOOR): string[] => hardReasons(files, floor);

describe('agent-samenvoegen/AC-14: hardeRedenen, floor files', () => {
  test('each own file of the floor mechanism is a floor file', () => {
    for (const own of ['.kit/floor.json', 'scripts/kit/floor.mjs', 'scripts/kit/floor-tests.mjs']) {
      expect(hard([update(own)]), own).toEqual([floorReason(own)]);
    }
  });

  test.each([
    'scripts/kit/pr-merge.mjs',
    'scripts/kit/merge-door.mjs',
    'scripts/kit/own-skills.mjs',
    'test/hooks/rolhek-aanvalscorpus.ts',
    'test/hooks/rolhek-padcorpus.ts',
    'test/security/resources.ts',
    'db/tests/app/security.psql',
    'db/tests/kit/tables.psql',
  ])('the landing script, the attack corpora and the security registry are floor files: %s', (own) => {
    expect(hard([update(own)]), 'filename').toEqual([floorReason(own)]);
    const renamed = { filename: 'src/web/elsewhere.ts', previous_filename: own, status: 'renamed' };
    expect(hard([renamed]), 'previous_filename only').toEqual([floorReason(own)]);
  });

  test('kit-app-parts/AC-59: a change to the kit table list is refused as a floor file', () => {
    expect(hard([update('db/tests/kit/tables.psql')])).toEqual([floorReason('db/tests/kit/tables.psql')]);
  });

  test('a file listed in the floor list on main is a floor file', () => {
    expect(hard([update(FLOOR_TEST)])).toEqual([floorReason(FLOOR_TEST)]);
  });

  test('previous_filename counts: a floor test renamed to another name', () => {
    const to = 'test/elders/nieuwe-naam.int.test.ts';
    const reason = hard([{ filename: to, previous_filename: FLOOR_TEST, status: 'renamed' }]);
    expect(reason).toEqual([floorReason(FLOOR_TEST)]);
  });

  test('a deleted floor test gives the floor reason and the test reason, in that order', () => {
    expect(hard([{ filename: FLOOR_TEST, status: 'removed' }])).toEqual([
      floorReason(FLOOR_TEST),
      testReason(FLOOR_TEST),
    ]);
  });

  test('names at most five paths and counts the rest, as AC-3', () => {
    const paths = Array.from({ length: 7 }, (_, i) => `.github/workflows/w${String(i)}.yml`);
    const reason = hard(paths.map((p) => update(p)));
    expect(reason).toEqual([hookReason(`${paths.slice(0, 5).join(', ')}, and 2 more`)]);
  });

  test('exactly five paths have no "and n more"', () => {
    const paths = Array.from({ length: 5 }, (_, i) => `.github/w${String(i)}.yml`);
    expect(hard(paths.map((p) => update(p)))).toEqual([hookReason(paths.join(', '))]);
  });
});

describe('the app part of the security suite is a floor file', () => {
  test.each(['test/security/app/oracle.ts', 'test/security/app/resources.ts'])(
    'kit-app-parts/AC-77: a change to %s, or a rename of it, is refused with the path',
    (file) => {
      expect(hard([update(file)]), 'filename').toEqual([floorReason(file)]);
      const renamed = { filename: 'src/web/elsewhere.ts', previous_filename: file, status: 'renamed' };
      expect(hard([renamed]), 'previous_filename only').toEqual([floorReason(file)]);
    },
  );
});

describe('agent-samenvoegen/AC-14: hardeRedenen, deleted tests', () => {
  test.each([
    'src/web/x.test.ts',
    'src/web/x.test.tsx',
    'e2e/x.spec.ts',
    'test/a/b.int.test.ts',
    'db/tests/policy_x.sql',
    'db/tests/app/functions.psql',
    'db/tests/kit/other.psql',
  ])('removed test file %s', (name) => {
    expect(hard([{ filename: name, status: 'removed' }])).toEqual([testReason(name)]);
  });

  test('a removed file that is no test gives no reason', () => {
    expect(hard([{ filename: 'src/web/x.ts', status: 'removed' }])).toEqual([]);
    expect(hard([{ filename: 'db/other/x.sql', status: 'removed' }])).toEqual([]);
    expect(hard([{ filename: 'db/other/x.psql', status: 'removed' }])).toEqual([]);
  });

  test('a modified test gives no reason', () => {
    expect(hard([update('src/web/x.test.ts')])).toEqual([]);
  });

  test('a test renamed to a non-test counts as deleted; the reason names the old path', () => {
    const reason = hard([{ filename: 'src/web/x.ts', previous_filename: 'src/web/x.test.ts', status: 'renamed' }]);
    expect(reason).toEqual([testReason('src/web/x.test.ts')]);
  });

  // Spec kit-app-parts: pg_prove runs only `.sql`, so a rename out of `.sql`, or of any test to `.psql`, switches the test off.
  test.each([
    ['db/tests/schrijfbaarheid.sql', 'db/tests/schrijfbaarheid.psql'],
    ['db/tests/app/own.sql', 'db/tests/app/own.psql'],
    ['db/tests/policy_x.sql', 'db/other/policy_x.sql'],
    ['db/tests/policy_x.sql', 'src/web/x.test.ts'],
    ['src/web/x.test.ts', 'db/tests/x.psql'],
    ['e2e/x.spec.ts', 'db/tests/app/x.psql'],
  ])('kit-app-parts/AC-58: %s renamed to %s is a deleted test', (previous, name) => {
    expect(hard([{ filename: name, previous_filename: previous, status: 'renamed' }])).toEqual([testReason(previous)]);
  });

  test('kit-app-parts/AC-58: a rename to another .sql name under db/tests is not a deleted test', () => {
    const to = { filename: 'db/tests/app/policy_y.sql', previous_filename: 'db/tests/policy_x.sql' };
    expect(hard([{ ...to, status: 'renamed' }])).toEqual([]);
  });

  test('kit-app-parts/AC-58: a row file renamed to another .psql name under db/tests is not a deleted test', () => {
    const to = { filename: 'db/tests/app/b.psql', previous_filename: 'db/tests/app/a.psql' };
    expect(hard([{ ...to, status: 'renamed' }])).toEqual([]);
  });

  test('a test renamed to another test file is not a deleted test', () => {
    expect(
      hard([{ filename: 'src/web/y.test.ts', previous_filename: 'src/web/x.test.ts', status: 'renamed' }]),
    ).toEqual([]);
  });
});

describe('agent-samenvoegen/AC-14: hardeRedenen, settings, hooks, workflows', () => {
  test.each([
    '.claude/x',
    '.claude/hooks/a/b.mjs',
    '.github/x',
    '.github/workflows/ci.yml',
    'rails/hooks/x',
    'lefthook.yml',
    'lefthook-local.yml',
  ])('%s', (name) => {
    expect(hard([update(name)])).toEqual([hookReason(name)]);
  });

  test('a path next to those folders is not caught', () => {
    expect(hard([update('rails/other/x'), update('docs/.github-notes.md'), update('src/lefthook.ts')])).toEqual([]);
  });

  test('a rename out of .github counts through previous_filename', () => {
    const reason = hard([{ filename: 'docs/ci.yml', previous_filename: '.github/ci.yml', status: 'renamed' }]);
    expect(reason).toEqual([hookReason('.github/ci.yml')]);
  });

  test('reasons come in the order floor, test, settings', () => {
    const reason = hard([
      update('.github/x'),
      { filename: 'src/web/x.test.ts', status: 'removed' },
      update('scripts/kit/floor.mjs'),
    ]);
    expect(reason).toEqual([
      floorReason('scripts/kit/floor.mjs'),
      testReason('src/web/x.test.ts'),
      hookReason('.github/x'),
    ]);
  });
});

describe('agent-samenvoegen/AC-14: hardeRedenen, clean and unreadable', () => {
  test('a clean PR gives no reason', () => {
    expect(hard([update('src/web/x.tsx'), update('docs/x.md')])).toEqual([]);
    expect(hard([])).toEqual([]);
  });

  test('a null file list gives only the unreadable reason', () => {
    expect(hard(null)).toEqual([UNREADABLE]);
  });

  test('a null floor list gives only the unreadable reason, also next to a hard path', () => {
    expect(hard([update('src/web/x.tsx')], null)).toEqual([UNREADABLE]);
    expect(hard([update('.github/x')], null)).toEqual([UNREADABLE]);
  });

  test('a floor list with shape errors gives only the unreadable reason', () => {
    expect(hard([update('.github/x')], BROKEN)).toEqual([UNREADABLE]);
  });

  test('a list item without filename makes the list unreadable', () => {
    expect(hard([update('src/web/x.tsx'), { status: 'modified' }])).toEqual([UNREADABLE]);
    expect(hard([{ filename: '', status: 'modified' }])).toEqual([UNREADABLE]);
  });
});

describe('agent-samenvoegen/AC-15: reviewRedenen', () => {
  const BRANCH = 'feat/land-without-prompt';
  const SLUG = 'feat-land-without-prompt';
  const SHORT = HEAD.slice(0, 7);
  const NONE = `no review package for the head ${SHORT} on ${BRANCH}: review this head first (#1517)`;
  const reason = (names: string[], branch = BRANCH, head = HEAD): string[] => reviewReasons(head, branch, names);

  test('the package of the head gives no reason', () => {
    expect(reason([`${SLUG}-${SHORT}.md`])).toEqual([]);
  });

  test('a fixdiff package of the head gives no reason', () => {
    expect(reason([`${SLUG}-${SHORT}-fix-1234567.md`])).toEqual([]);
  });

  test('other files next to the right one do not matter', () => {
    expect(reason(['notes.txt', `${SLUG}-${'c'.repeat(7)}.md`, `${SLUG}-${SHORT}.md`])).toEqual([]);
  });

  test('an empty list (or no folder) gives the reason', () => {
    expect(reason([])).toEqual([NONE]);
  });

  test('a package of an older head gives the reason', () => {
    expect(reason([`${SLUG}-${'c'.repeat(7)}.md`, `${SLUG}-${'c'.repeat(7)}-fix-1234567.md`])).toEqual([NONE]);
  });

  test('a package of another branch gives the reason', () => {
    expect(reason([`feat-other-${SHORT}.md`])).toEqual([NONE]);
  });

  test('a branch with characters outside the slug set is matched by its slug', () => {
    expect(reason([`fix-a-b-c_d.e-${SHORT}.md`], 'fix/a b:c_d.e')).toEqual([]);
  });

  test('the reason names the first seven characters of the head and the branch', () => {
    const head = `1234567${'a'.repeat(33)}`;
    expect(reason([], 'detached', head)).toEqual([
      'no review package for the head 1234567 on detached: review this head first (#1517)',
    ]);
  });

  test.each([
    `${SLUG}-${SHORT}-fix-xyz.md`,
    `${SLUG}-${SHORT}-fix-12345678.md`,
    `${SLUG}-${SHORT}-fix-.md`,
    `${SLUG}-${SHORT}x.md`,
    `${SLUG}-${SHORT}.md.bak`,
    `${SLUG}-${SHORT}-extra.md`,
    `${SLUG}-${SHORT}`,
    `x${SLUG}-${SHORT}.md`,
    `${SLUG}-${HEAD.slice(0, 6)}.md`,
    `${SLUG}-fix-1234567.md`,
  ])('near miss %s is refused', (name) => {
    expect(reason([name])).toEqual([NONE]);
  });
});

describe('agent-samenvoegen/AC-15: pakketSlug and branchVan', () => {
  test('pakketSlug replaces every character outside [A-Za-z0-9._-] with a dash', () => {
    expect(branchSlug('feat/land-without-prompt')).toBe('feat-land-without-prompt');
    expect(branchSlug('Fix_1.2/a b:c')).toBe('Fix_1.2-a-b-c');
    expect(branchSlug('plain-name')).toBe('plain-name');
    expect(branchSlug('é/ü')).toBe('---');
  });

  test('branchVan gives detached outside a git repository', () => {
    expect(branchOf(mkdtempSync(path.join(tmpdir(), 'branchvan-')))).toBe('detached');
  });

  test('branchVan gives the short branch name of this worktree, or detached', () => {
    const name = branchOf(path.join(import.meta.dirname, '../..'));
    expect(name).not.toContain('refs/heads/');
    expect(name.length).toBeGreaterThan(0);
  });
});

// AC-16: landRedenen with a fake API per endpoint.
type World = Record<string, unknown>;

const check = (name: string, sha: string, conclusion = 'success') => ({
  id: 1,
  name,
  head_sha: sha,
  status: 'completed',
  conclusion,
  app: { id: ACTIONS },
});

function world(files: Record<string, unknown>[]): World {
  return {
    [`repos/${REPO}/branches/main`]: { commit: { sha: MAIN } },
    [`repos/${REPO}/contents/.claude/gates.json?ref=${MAIN}`]: { content: b64(fresh()) },
    [`repos/${REPO}/contents/.claude/decisions.json?ref=${MAIN}`]: { content: b64({ requiredChecks: REQUIRED }) },
    [`repos/${REPO}/contents/.kit/floor.json?ref=${MAIN}`]: { content: b64(FLOOR) },
    [`repos/${REPO}/contents/.claude/gates.app.json?ref=${MAIN}`]: new Error('gh: Not Found (HTTP 404)'),
    [`repos/${REPO}/pulls/7`]: {
      state: 'open',
      draft: false,
      base: { ref: 'main' },
      head: { sha: HEAD, repo: { full_name: REPO } },
    },
    [`repos/${REPO}/pulls/7/files`]: files,
    [`repos/${REPO}/commits/${HEAD}/check-runs`]: { check_runs: REQUIRED.map((n) => check(n, HEAD)) },
    [`repos/${REPO}/commits/${MAIN}/check-runs?filter=all`]: { check_runs: [check('gate:fast', MAIN)] },
  };
}

function api(w: World, calls: string[] = []) {
  return (endpoint: string) => {
    const key = endpoint.replace(/[?&]per_page=100&page=\d+$/, '');
    calls.push(key);
    if (!(key in w)) throw new Error(`unknown endpoint ${key}`);
    const answer = w[key];
    if (answer instanceof Error) throw answer;
    return answer;
  };
}

const BRANCH = 'feat/land-without-prompt';
const PACKAGE = [`feat-land-without-prompt-${HEAD.slice(0, 7)}.md`];
const NO_PACKAGE = `no review package for the head ${HEAD.slice(0, 7)} on ${BRANCH}: review this head first (#1517)`;
const land = (w: World, over: Record<string, unknown> = {}, calls: string[] = []) =>
  landReasons(api(w, calls), {
    repo: REPO,
    number: 7,
    head: HEAD,
    branch: BRANCH,
    packages: PACKAGE,
    ...over,
  });
/** The world with the path table of this repository: the fixture `nieuw()` protects fewer paths. */
const REAL_TABLE: unknown = JSON.parse(
  readFileSync(path.join(import.meta.dirname, '../../.claude/gates.json'), 'utf8'),
);
const withRealTable = (files: Record<string, unknown>[]): World => ({
  ...world(files),
  [`repos/${REPO}/contents/.claude/gates.json?ref=${MAIN}`]: { content: b64(REAL_TABLE) },
});
const CLEAN = [{ filename: 'src/web/x.tsx', status: 'modified' }];
const OWNER_PATH = '.claude/settings.json';

describe('agent-samenvoegen/AC-16: landRedenen', () => {
  test('everything green with a package gives no reasons', () => {
    const out = land(world(CLEAN));
    expect(out.reasons).toEqual([]);
    expect(out.notes ?? []).toEqual([]);
  });

  test('a missing package gives the AC-15 reason', () => {
    expect(land(world(CLEAN), { packages: [] }).reasons).toEqual([NO_PACKAGE]);
  });

  test('a package of an older head gives the AC-15 reason', () => {
    const old = ['feat-land-without-prompt-ccccccc.md'];
    expect(land(world(CLEAN), { packages: old }).reasons).toEqual([NO_PACKAGE]);
  });

  test('a hard path is refused, next to its owner path', () => {
    const out = land(world([{ filename: OWNER_PATH, status: 'modified' }]));
    expect(out).toEqual({ reasons: [pathReason(OWNER_PATH), hookReason(OWNER_PATH)] });
  });

  test('a deleted test is refused, next to its owner path', () => {
    const out = land(withRealTable([{ filename: 'src/web/x.test.ts', status: 'removed' }]));
    expect(out).toEqual({ reasons: [pathReason('src/web/x.test.ts'), testReason('src/web/x.test.ts')] });
  });

  test('a floor file is refused, next to its owner path', () => {
    const out = land(withRealTable([update('scripts/kit/floor.mjs')]));
    expect(out).toEqual({ reasons: [pathReason('scripts/kit/floor.mjs'), floorReason('scripts/kit/floor.mjs')] });
  });

  test('order: beoordeelMerge reasons, then AC-14, then AC-15', () => {
    const w = world([{ filename: OWNER_PATH, status: 'modified' }]);
    w[`repos/${REPO}/pulls/7`] = {
      state: 'open',
      draft: true,
      base: { ref: 'main' },
      head: { sha: HEAD, repo: { full_name: REPO } },
    };
    const out = land(w, { packages: [] });
    expect(out.reasons).toEqual(['the PR is a draft', pathReason(OWNER_PATH), hookReason(OWNER_PATH), NO_PACKAGE]);
  });

  test('an invalid head stops beoordeelMerge early but AC-14 and AC-15 reasons are still added', () => {
    const out = land(world([update('.github/x')]), { head: 'zzz', packages: [] });
    expect(out.reasons).toEqual([
      'no valid local HEAD',
      hookReason('.github/x'),
      'no review package for the head zzz on feat/land-without-prompt: review this head first (#1517)',
    ]);
  });

  test('the wrong mode stops beoordeelMerge early but AC-14 and AC-15 reasons are still added', () => {
    const w = world([update('.github/x')]);
    w[`repos/${REPO}/contents/.claude/gates.json?ref=${MAIN}`] = { content: b64({ ...fresh(), merge: 'eigenaar' }) };
    const out = land(w, { packages: [] });
    expect(out.reasons).toEqual([
      'the mode on main is not "niet-kritiek": the owner lands it',
      hookReason('.github/x'),
      NO_PACKAGE,
    ]);
  });

  test('an unreadable tip of main gives its own reason and the unreadable reason of AC-14', () => {
    const w = world(CLEAN);
    w[`repos/${REPO}/branches/main`] = { commit: { sha: 'not-a-sha' } };
    const out = land(w);
    expect(out.reasons).toEqual(['the tip of main cannot be read', UNREADABLE]);
  });

  test('an unreadable floor.json on the tip gives the owner path and the unreadable reason of AC-14', () => {
    const w = world([update('.github/x')]);
    w[`repos/${REPO}/contents/.kit/floor.json?ref=${MAIN}`] = new Error('gh: Not Found (HTTP 404)');
    expect(land(w).reasons).toEqual([pathReason('.github/x'), UNREADABLE]);
  });

  test('a floor.json with shape errors gives the unreadable reason', () => {
    const w = world(CLEAN);
    w[`repos/${REPO}/contents/.kit/floor.json?ref=${MAIN}`] = { content: b64(BROKEN) };
    expect(land(w).reasons).toEqual([UNREADABLE]);
  });

  test('an unreadable file list gives the unreadable reasons of AC-3 and AC-14', () => {
    const w = world(CLEAN);
    w[`repos/${REPO}/pulls/7/files`] = new Error('boom');
    expect(land(w).reasons).toEqual([
      'the files of the PR or the path table on main cannot be read: the owner lands it',
      UNREADABLE,
    ]);
  });

  test('a file without filename makes the list unreadable for AC-14', () => {
    const w = world([{ status: 'modified' }]);
    expect(land(w).reasons).toContain(UNREADABLE);
  });

  test('floor.json is read once, from the tip of main, through the contents API', () => {
    const calls: string[] = [];
    land(world(CLEAN), {}, calls);
    expect(calls.filter((e) => e.includes('.kit/floor.json'))).toEqual([
      `repos/${REPO}/contents/.kit/floor.json?ref=${MAIN}`,
    ]);
  });

  test('the reasons of the path check, AC-14 and AC-15 come together', () => {
    const out = land(world([update('.github/x')]), { packages: [] });
    expect(out).toEqual({ reasons: [pathReason('.github/x'), hookReason('.github/x'), NO_PACKAGE] });
  });
});

describe('agent-samenvoegen/AC-16: pakketNamen', () => {
  const temporary = () => mkdtempSync(path.join(tmpdir(), 'pakketnamen-'));

  test('no .reviewpakket folder gives an empty list', () => {
    expect(packageNames(temporary())).toEqual([]);
  });

  test('.reviewpakket as a file gives an empty list', () => {
    const root = temporary();
    writeFileSync(path.join(root, '.reviewpakket'), 'not a folder');
    expect(packageNames(root)).toEqual([]);
  });

  test('a folder gives exactly its file names', () => {
    const root = temporary();
    mkdirSync(path.join(root, '.reviewpakket'));
    for (const name of ['a-1234567.md', 'a-1234567-fix-abcdef0.md', 'notes.txt'])
      writeFileSync(path.join(root, '.reviewpakket', name), 'x');
    expect(packageNames(root).toSorted()).toEqual(['a-1234567-fix-abcdef0.md', 'a-1234567.md', 'notes.txt']);
  });
});

describe('agent-samenvoegen/AC-16: landRedenen when the tip of main read throws', () => {
  test('it does not throw: thrown message, AC-14 unreadable reason, then AC-15 reason', () => {
    const w = world(CLEAN);
    w[`repos/${REPO}/branches/main`] = new Error('boom: main unreachable');
    expect(land(w, { packages: [] }).reasons).toEqual(['boom: main unreachable', UNREADABLE, NO_PACKAGE]);
  });

  test('with a matching package only the thrown message and the AC-14 reason remain', () => {
    const w = world(CLEAN);
    w[`repos/${REPO}/branches/main`] = new Error('boom: main unreachable');
    expect(land(w).reasons).toEqual(['boom: main unreachable', UNREADABLE]);
  });
});

describe('agent-samenvoegen/AC-15: reviewRedenen with an invalid head', () => {
  test.each([
    ['', 'feat-x-.md'],
    ['abc', 'feat-x-abc.md'],
    ['abc1234', 'feat-x-abc1234.md'],
  ])('head %j is refused although %s is listed', (head, name) => {
    expect(reviewReasons(head, 'feat/x', [name])).toEqual([
      `no review package for the head ${head.slice(0, 7)} on feat/x: review this head first (#1517)`,
    ]);
  });
});

describe('agent-samenvoegen/AC-14: hardeRedenen with a malformed previous_filename', () => {
  test.each([[42], [{}], [['a']], [true], ['']])(
    'previous_filename %j gives only the unreadable reason',
    (previous) => {
      expect(hard([{ filename: 'src/web/x.ts', previous_filename: previous, status: 'renamed' }])).toEqual([
        UNREADABLE,
      ]);
    },
  );
});

// floor-gate/AC-5: the landing script compares no list of its own; a PR that drops an entry touches .kit/floor.json and a
// PR that touches the gate itself touches a floor file, so each gets the floor refusal.
describe('floor-gate/AC-5: hardeRedenen, the floor gate', () => {
  test('floor-gate/AC-5: a PR that drops an entry (touches .kit/floor.json) gets the floor refusal', () => {
    expect(hard([update('.kit/floor.json')])).toEqual([floorReason('.kit/floor.json')]);
  });

  test('floor-gate/AC-5: a PR that touches scripts/kit/floor-gate.mjs gets the floor refusal', () => {
    expect(hard([update('scripts/kit/floor-gate.mjs')])).toEqual([floorReason('scripts/kit/floor-gate.mjs')]);
  });

  test('floor-gate/AC-5: a drop together with the gate script gets one refusal naming both files', () => {
    const reason = hard([update('scripts/kit/floor-gate.mjs'), update('.kit/floor.json')]);
    expect(reason).toHaveLength(1);
    expect(reason[0]).toContain('scripts/kit/floor-gate.mjs');
    expect(reason[0]).toContain('.kit/floor.json');
  });
});
