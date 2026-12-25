import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { hardeRedenen, landRedenen, reviewRedenen, TIJDELIJK_TOT } from '../../scripts/kit/pr-merge.mjs';
import { branchVan, pakketNamen, pakketSlug } from '../../scripts/kit/reviewpakket.mjs';
import { nieuw } from '../rails/padtabel-kit';

// Spec agent-samenvoegen AC-14 (hard refusals), AC-15 (head check, lesson #1517) and AC-16 (landRedenen), with the edge
// rows for them. Fake API like test/scripts/pr-merge-tijdelijk.test.ts.
const REPO = 'BramLambertJansen/template';
const HEAD = 'a'.repeat(40);
const MAIN = 'b'.repeat(40);
const ACTIONS = 15368;
const VEREIST = ['gate:fast', 'check-core'];
const b64 = (waarde: unknown) => Buffer.from(JSON.stringify(waarde)).toString('base64');
const VOOR = new Date('2026-12-31T23:59:59Z');
const NA = new Date(`${TIJDELIJK_TOT}T00:00:00Z`);

const VLOER: unknown = JSON.parse(readFileSync(path.join(import.meta.dirname, '../../.kit/floor.json'), 'utf8'));
const isRecord = (waarde: unknown): waarde is Record<string, unknown> =>
  typeof waarde === 'object' && waarde !== null && !Array.isArray(waarde);
const vloerBestand = (): string => {
  const uitkomsten = isRecord(VLOER) ? VLOER['outcomes'] : undefined;
  for (const lijst of isRecord(uitkomsten) ? Object.values(uitkomsten) : []) {
    const eerste: unknown = Array.isArray(lijst) ? lijst[0] : undefined;
    const bestand = isRecord(eerste) ? eerste['file'] : undefined;
    if (typeof bestand === 'string') return bestand;
  }
  throw new Error('no floor file in .kit/floor.json');
};
const VLOER_TEST = vloerBestand();
const KAPOT: unknown = { ...(isRecord(VLOER) ? VLOER : {}), outcomes: 'not an object' };

const ONLEESBAAR = 'the files of the PR or the floor list on main cannot be read: the owner lands it';
const vloerReden = (paden: string) => `touches a floor file (${paden}): the owner lands it`;
const testReden = (paden: string) => `deletes a test (${paden}): the owner lands it`;
const hookReden = (paden: string) => `changes settings, hooks or workflows (${paden}): the owner lands it`;
const wijzig = (filename: string, extra: Record<string, unknown> = {}) => ({ filename, status: 'modified', ...extra });
const hard = (bestanden: unknown[] | null, vloer: unknown = VLOER): string[] => hardeRedenen(bestanden, vloer);

describe('agent-samenvoegen/AC-14: hardeRedenen, floor files', () => {
  test('each own file of the floor mechanism is a floor file', () => {
    for (const eigen of ['.kit/floor.json', 'scripts/kit/floor.mjs', 'scripts/kit/floor-tests.mjs']) {
      expect(hard([wijzig(eigen)]), eigen).toEqual([vloerReden(eigen)]);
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
  ])('the landing script, the attack corpora and the security registry are floor files: %s', (eigen) => {
    expect(hard([wijzig(eigen)]), 'filename').toEqual([vloerReden(eigen)]);
    const hernoemd = { filename: 'src/web/elsewhere.ts', previous_filename: eigen, status: 'renamed' };
    expect(hard([hernoemd]), 'previous_filename only').toEqual([vloerReden(eigen)]);
  });

  test('kit-app-parts/AC-59: a change to the kit table list is refused as a floor file', () => {
    expect(hard([wijzig('db/tests/kit/tables.psql')])).toEqual([vloerReden('db/tests/kit/tables.psql')]);
  });

  test('a file listed in the floor list on main is a floor file', () => {
    expect(hard([wijzig(VLOER_TEST)])).toEqual([vloerReden(VLOER_TEST)]);
  });

  test('previous_filename counts: a floor test renamed to another name', () => {
    const naar = 'test/elders/nieuwe-naam.int.test.ts';
    const reden = hard([{ filename: naar, previous_filename: VLOER_TEST, status: 'renamed' }]);
    expect(reden).toEqual([vloerReden(VLOER_TEST)]);
  });

  test('a deleted floor test gives the floor reason and the test reason, in that order', () => {
    expect(hard([{ filename: VLOER_TEST, status: 'removed' }])).toEqual([
      vloerReden(VLOER_TEST),
      testReden(VLOER_TEST),
    ]);
  });

  test('names at most five paths and counts the rest, as AC-3', () => {
    const paden = Array.from({ length: 7 }, (_, i) => `.github/workflows/w${String(i)}.yml`);
    const reden = hard(paden.map((p) => wijzig(p)));
    expect(reden).toEqual([hookReden(`${paden.slice(0, 5).join(', ')}, and 2 more`)]);
  });

  test('exactly five paths have no "and n more"', () => {
    const paden = Array.from({ length: 5 }, (_, i) => `.github/w${String(i)}.yml`);
    expect(hard(paden.map((p) => wijzig(p)))).toEqual([hookReden(paden.join(', '))]);
  });
});

describe('the app part of the security suite is a floor file', () => {
  test.each(['test/security/app/oracle.ts', 'test/security/app/resources.ts'])(
    'kit-app-parts/AC-77: a change to %s, or a rename of it, is refused with the path',
    (file) => {
      expect(hard([wijzig(file)]), 'filename').toEqual([vloerReden(file)]);
      const renamed = { filename: 'src/web/elsewhere.ts', previous_filename: file, status: 'renamed' };
      expect(hard([renamed]), 'previous_filename only').toEqual([vloerReden(file)]);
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
  ])('removed test file %s', (naam) => {
    expect(hard([{ filename: naam, status: 'removed' }])).toEqual([testReden(naam)]);
  });

  test('a removed file that is no test gives no reason', () => {
    expect(hard([{ filename: 'src/web/x.ts', status: 'removed' }])).toEqual([]);
    expect(hard([{ filename: 'db/other/x.sql', status: 'removed' }])).toEqual([]);
    expect(hard([{ filename: 'db/other/x.psql', status: 'removed' }])).toEqual([]);
  });

  test('a modified test gives no reason', () => {
    expect(hard([wijzig('src/web/x.test.ts')])).toEqual([]);
  });

  test('a test renamed to a non-test counts as deleted; the reason names the old path', () => {
    const reden = hard([{ filename: 'src/web/x.ts', previous_filename: 'src/web/x.test.ts', status: 'renamed' }]);
    expect(reden).toEqual([testReden('src/web/x.test.ts')]);
  });

  // Spec kit-app-parts: pg_prove runs only `.sql`, so a rename out of `.sql`, or of any test to `.psql`, switches the test off.
  test.each([
    ['db/tests/schrijfbaarheid.sql', 'db/tests/schrijfbaarheid.psql'],
    ['db/tests/app/own.sql', 'db/tests/app/own.psql'],
    ['db/tests/policy_x.sql', 'db/other/policy_x.sql'],
    ['db/tests/policy_x.sql', 'src/web/x.test.ts'],
    ['src/web/x.test.ts', 'db/tests/x.psql'],
    ['e2e/x.spec.ts', 'db/tests/app/x.psql'],
  ])('kit-app-parts/AC-58: %s renamed to %s is a deleted test', (vorige, naam) => {
    expect(hard([{ filename: naam, previous_filename: vorige, status: 'renamed' }])).toEqual([testReden(vorige)]);
  });

  test('kit-app-parts/AC-58: a rename to another .sql name under db/tests is not a deleted test', () => {
    const naar = { filename: 'db/tests/app/policy_y.sql', previous_filename: 'db/tests/policy_x.sql' };
    expect(hard([{ ...naar, status: 'renamed' }])).toEqual([]);
  });

  test('kit-app-parts/AC-58: a row file renamed to another .psql name under db/tests is not a deleted test', () => {
    const naar = { filename: 'db/tests/app/b.psql', previous_filename: 'db/tests/app/a.psql' };
    expect(hard([{ ...naar, status: 'renamed' }])).toEqual([]);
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
  ])('%s', (naam) => {
    expect(hard([wijzig(naam)])).toEqual([hookReden(naam)]);
  });

  test('a path next to those folders is not caught', () => {
    expect(hard([wijzig('rails/other/x'), wijzig('docs/.github-notes.md'), wijzig('src/lefthook.ts')])).toEqual([]);
  });

  test('a rename out of .github counts through previous_filename', () => {
    const reden = hard([{ filename: 'docs/ci.yml', previous_filename: '.github/ci.yml', status: 'renamed' }]);
    expect(reden).toEqual([hookReden('.github/ci.yml')]);
  });

  test('reasons come in the order floor, test, settings', () => {
    const reden = hard([
      wijzig('.github/x'),
      { filename: 'src/web/x.test.ts', status: 'removed' },
      wijzig('scripts/kit/floor.mjs'),
    ]);
    expect(reden).toEqual([
      vloerReden('scripts/kit/floor.mjs'),
      testReden('src/web/x.test.ts'),
      hookReden('.github/x'),
    ]);
  });
});

describe('agent-samenvoegen/AC-14: hardeRedenen, clean and unreadable', () => {
  test('a clean PR gives no reason', () => {
    expect(hard([wijzig('src/web/x.tsx'), wijzig('docs/x.md')])).toEqual([]);
    expect(hard([])).toEqual([]);
  });

  test('a null file list gives only the unreadable reason', () => {
    expect(hard(null)).toEqual([ONLEESBAAR]);
  });

  test('a null floor list gives only the unreadable reason, also next to a hard path', () => {
    expect(hard([wijzig('src/web/x.tsx')], null)).toEqual([ONLEESBAAR]);
    expect(hard([wijzig('.github/x')], null)).toEqual([ONLEESBAAR]);
  });

  test('a floor list with shape errors gives only the unreadable reason', () => {
    expect(hard([wijzig('.github/x')], KAPOT)).toEqual([ONLEESBAAR]);
  });

  test('a list item without filename makes the list unreadable', () => {
    expect(hard([wijzig('src/web/x.tsx'), { status: 'modified' }])).toEqual([ONLEESBAAR]);
    expect(hard([{ filename: '', status: 'modified' }])).toEqual([ONLEESBAAR]);
  });
});

describe('agent-samenvoegen/AC-15: reviewRedenen', () => {
  const BRANCH = 'feat/land-without-prompt';
  const SLUG = 'feat-land-without-prompt';
  const KORT = HEAD.slice(0, 7);
  const GEEN = `no review package for the head ${KORT} on ${BRANCH}: review this head first (#1517)`;
  const reden = (namen: string[], branch = BRANCH, head = HEAD): string[] => reviewRedenen(head, branch, namen);

  test('the package of the head gives no reason', () => {
    expect(reden([`${SLUG}-${KORT}.md`])).toEqual([]);
  });

  test('a fixdiff package of the head gives no reason', () => {
    expect(reden([`${SLUG}-${KORT}-fix-1234567.md`])).toEqual([]);
  });

  test('other files next to the right one do not matter', () => {
    expect(reden(['notes.txt', `${SLUG}-${'c'.repeat(7)}.md`, `${SLUG}-${KORT}.md`])).toEqual([]);
  });

  test('an empty list (or no folder) gives the reason', () => {
    expect(reden([])).toEqual([GEEN]);
  });

  test('a package of an older head gives the reason', () => {
    expect(reden([`${SLUG}-${'c'.repeat(7)}.md`, `${SLUG}-${'c'.repeat(7)}-fix-1234567.md`])).toEqual([GEEN]);
  });

  test('a package of another branch gives the reason', () => {
    expect(reden([`feat-other-${KORT}.md`])).toEqual([GEEN]);
  });

  test('a branch with characters outside the slug set is matched by its slug', () => {
    expect(reden([`fix-a-b-c_d.e-${KORT}.md`], 'fix/a b:c_d.e')).toEqual([]);
  });

  test('the reason names the first seven characters of the head and the branch', () => {
    const head = `1234567${'a'.repeat(33)}`;
    expect(reden([], 'detached', head)).toEqual([
      'no review package for the head 1234567 on detached: review this head first (#1517)',
    ]);
  });

  test.each([
    `${SLUG}-${KORT}-fix-xyz.md`,
    `${SLUG}-${KORT}-fix-12345678.md`,
    `${SLUG}-${KORT}-fix-.md`,
    `${SLUG}-${KORT}x.md`,
    `${SLUG}-${KORT}.md.bak`,
    `${SLUG}-${KORT}-extra.md`,
    `${SLUG}-${KORT}`,
    `x${SLUG}-${KORT}.md`,
    `${SLUG}-${HEAD.slice(0, 6)}.md`,
    `${SLUG}-fix-1234567.md`,
  ])('near miss %s is refused', (naam) => {
    expect(reden([naam])).toEqual([GEEN]);
  });
});

describe('agent-samenvoegen/AC-15: pakketSlug and branchVan', () => {
  test('pakketSlug replaces every character outside [A-Za-z0-9._-] with a dash', () => {
    expect(pakketSlug('feat/land-without-prompt')).toBe('feat-land-without-prompt');
    expect(pakketSlug('Fix_1.2/a b:c')).toBe('Fix_1.2-a-b-c');
    expect(pakketSlug('plain-name')).toBe('plain-name');
    expect(pakketSlug('é/ü')).toBe('---');
  });

  test('branchVan gives detached outside a git repository', () => {
    expect(branchVan(mkdtempSync(path.join(tmpdir(), 'branchvan-')))).toBe('detached');
  });

  test('branchVan gives the short branch name of this worktree, or detached', () => {
    const naam = branchVan(path.join(import.meta.dirname, '../..'));
    expect(naam).not.toContain('refs/heads/');
    expect(naam.length).toBeGreaterThan(0);
  });
});

// AC-16: landRedenen with a fake API per endpoint.
type Wereld = Record<string, unknown>;

const check = (name: string, sha: string, conclusion = 'success') => ({
  id: 1,
  name,
  head_sha: sha,
  status: 'completed',
  conclusion,
  app: { id: ACTIONS },
});

function wereld(bestanden: Record<string, unknown>[]): Wereld {
  return {
    [`repos/${REPO}/branches/main`]: { commit: { sha: MAIN } },
    [`repos/${REPO}/contents/.claude/gates.json?ref=${MAIN}`]: { content: b64(nieuw()) },
    [`repos/${REPO}/contents/.claude/decisions.json?ref=${MAIN}`]: { content: b64({ requiredChecks: VEREIST }) },
    [`repos/${REPO}/contents/.kit/floor.json?ref=${MAIN}`]: { content: b64(VLOER) },
    [`repos/${REPO}/contents/.claude/gates.app.json?ref=${MAIN}`]: new Error('gh: Not Found (HTTP 404)'),
    [`repos/${REPO}/pulls/7`]: {
      state: 'open',
      draft: false,
      base: { ref: 'main' },
      head: { sha: HEAD, repo: { full_name: REPO } },
    },
    [`repos/${REPO}/pulls/7/files`]: bestanden,
    [`repos/${REPO}/commits/${HEAD}/check-runs`]: { check_runs: VEREIST.map((n) => check(n, HEAD)) },
    [`repos/${REPO}/commits/${MAIN}/check-runs?filter=all`]: { check_runs: [check('gate:fast', MAIN)] },
  };
}

function api(w: Wereld, aanroepen: string[] = []) {
  return (endpoint: string) => {
    const sleutel = endpoint.replace(/[?&]per_page=100&page=\d+$/, '');
    aanroepen.push(sleutel);
    if (!(sleutel in w)) throw new Error(`unknown endpoint ${sleutel}`);
    const antwoord = w[sleutel];
    if (antwoord instanceof Error) throw antwoord;
    return antwoord;
  };
}

const BRANCH = 'feat/land-without-prompt';
const PAKKET = [`feat-land-without-prompt-${HEAD.slice(0, 7)}.md`];
const GEEN_PAKKET = `no review package for the head ${HEAD.slice(0, 7)} on ${BRANCH}: review this head first (#1517)`;
const land = (w: Wereld, over: Record<string, unknown> = {}, aanroepen: string[] = []) =>
  landRedenen(api(w, aanroepen), {
    repo: REPO,
    nummer: 7,
    head: HEAD,
    nu: VOOR,
    branch: BRANCH,
    pakketten: PAKKET,
    ...over,
  });
const SCHOON = [{ filename: 'src/web/x.tsx', status: 'modified' }];
const OWNER_PAD = '.claude/settings.json';

describe('agent-samenvoegen/AC-16: landRedenen', () => {
  test('everything green with a package gives no reasons', () => {
    const uit = land(wereld(SCHOON));
    expect(uit.redenen).toEqual([]);
    expect(uit.notities ?? []).toEqual([]);
  });

  test('a missing package gives the AC-15 reason', () => {
    expect(land(wereld(SCHOON), { pakketten: [] }).redenen).toEqual([GEEN_PAKKET]);
  });

  test('a package of an older head gives the AC-15 reason', () => {
    const oud = ['feat-land-without-prompt-ccccccc.md'];
    expect(land(wereld(SCHOON), { pakketten: oud }).redenen).toEqual([GEEN_PAKKET]);
  });

  test('a hard path stays refused while the temporary exception is active; the owner path moves to notes', () => {
    const uit = land(wereld([{ filename: OWNER_PAD, status: 'modified' }]), { nu: VOOR });
    expect(uit.redenen).toEqual([hookReden(OWNER_PAD)]);
    expect(uit.notities).toEqual([expect.stringMatching(/TEMPORARY EXCEPTION until 2027-01-01.*protected path/)]);
  });

  test('a deleted test is refused while the temporary exception is active', () => {
    const uit = land(wereld([{ filename: 'src/web/x.test.ts', status: 'removed' }]), { nu: VOOR });
    expect(uit.redenen).toEqual([testReden('src/web/x.test.ts')]);
  });

  test('a floor file is refused while the temporary exception is active', () => {
    const uit = land(wereld([wijzig('scripts/kit/floor.mjs')]), { nu: VOOR });
    expect(uit.redenen).toContain(vloerReden('scripts/kit/floor.mjs'));
  });

  test('after the exception the owner path and the hard reason are both refused', () => {
    const uit = land(wereld([{ filename: OWNER_PAD, status: 'modified' }]), { nu: NA });
    expect(uit.redenen).toHaveLength(2);
    expect(uit.redenen[0]).toMatch(/protected path/);
    expect(uit.redenen[1]).toBe(hookReden(OWNER_PAD));
    expect(uit.notities).toBeUndefined();
  });

  test('order: beoordeelMerge reasons, then AC-14, then AC-15', () => {
    const w = wereld([{ filename: OWNER_PAD, status: 'modified' }]);
    w[`repos/${REPO}/pulls/7`] = {
      state: 'open',
      draft: true,
      base: { ref: 'main' },
      head: { sha: HEAD, repo: { full_name: REPO } },
    };
    const uit = land(w, { pakketten: [] });
    expect(uit.redenen).toEqual(['the PR is a draft', hookReden(OWNER_PAD), GEEN_PAKKET]);
  });

  test('an invalid head stops beoordeelMerge early but AC-14 and AC-15 reasons are still added', () => {
    const uit = land(wereld([wijzig('.github/x')]), { head: 'zzz', pakketten: [] });
    expect(uit.redenen).toEqual([
      'no valid local HEAD',
      hookReden('.github/x'),
      'no review package for the head zzz on feat/land-without-prompt: review this head first (#1517)',
    ]);
  });

  test('the wrong mode stops beoordeelMerge early but AC-14 and AC-15 reasons are still added', () => {
    const w = wereld([wijzig('.github/x')]);
    w[`repos/${REPO}/contents/.claude/gates.json?ref=${MAIN}`] = { content: b64({ ...nieuw(), merge: 'eigenaar' }) };
    const uit = land(w, { pakketten: [] });
    expect(uit.redenen).toEqual([
      'the mode on main is not "niet-kritiek": the owner lands it',
      hookReden('.github/x'),
      GEEN_PAKKET,
    ]);
  });

  test('an unreadable tip of main gives its own reason and the unreadable reason of AC-14', () => {
    const w = wereld(SCHOON);
    w[`repos/${REPO}/branches/main`] = { commit: { sha: 'not-a-sha' } };
    const uit = land(w);
    expect(uit.redenen).toEqual(['the tip of main cannot be read', ONLEESBAAR]);
  });

  test('an unreadable floor.json on the tip gives only the unreadable reason of AC-14', () => {
    const w = wereld([wijzig('.github/x')]);
    w[`repos/${REPO}/contents/.kit/floor.json?ref=${MAIN}`] = new Error('gh: Not Found (HTTP 404)');
    expect(land(w).redenen).toEqual([ONLEESBAAR]);
  });

  test('a floor.json with shape errors gives the unreadable reason', () => {
    const w = wereld(SCHOON);
    w[`repos/${REPO}/contents/.kit/floor.json?ref=${MAIN}`] = { content: b64(KAPOT) };
    expect(land(w).redenen).toEqual([ONLEESBAAR]);
  });

  test('an unreadable file list gives the unreadable reasons of AC-3 and AC-14', () => {
    const w = wereld(SCHOON);
    w[`repos/${REPO}/pulls/7/files`] = new Error('boom');
    expect(land(w).redenen).toEqual([
      'the files of the PR or the path table on main cannot be read: the owner lands it',
      ONLEESBAAR,
    ]);
  });

  test('a file without filename makes the list unreadable for AC-14', () => {
    const w = wereld([{ status: 'modified' }]);
    expect(land(w).redenen).toContain(ONLEESBAAR);
  });

  test('floor.json is read once, from the tip of main, through the contents API', () => {
    const aanroepen: string[] = [];
    land(wereld(SCHOON), {}, aanroepen);
    expect(aanroepen.filter((e) => e.includes('.kit/floor.json'))).toEqual([
      `repos/${REPO}/contents/.kit/floor.json?ref=${MAIN}`,
    ]);
  });

  test('reasons from AC-14 and AC-15 never lift, also without nu', () => {
    const uit = land(wereld([wijzig('.github/x')]), { nu: undefined, pakketten: [] });
    expect(uit.redenen).toContain(hookReden('.github/x'));
    expect(uit.redenen).toContain(GEEN_PAKKET);
  });
});

describe('agent-samenvoegen/AC-16: pakketNamen', () => {
  const tijdelijk = () => mkdtempSync(path.join(tmpdir(), 'pakketnamen-'));

  test('no .reviewpakket folder gives an empty list', () => {
    expect(pakketNamen(tijdelijk())).toEqual([]);
  });

  test('.reviewpakket as a file gives an empty list', () => {
    const root = tijdelijk();
    writeFileSync(path.join(root, '.reviewpakket'), 'not a folder');
    expect(pakketNamen(root)).toEqual([]);
  });

  test('a folder gives exactly its file names', () => {
    const root = tijdelijk();
    mkdirSync(path.join(root, '.reviewpakket'));
    for (const naam of ['a-1234567.md', 'a-1234567-fix-abcdef0.md', 'notes.txt'])
      writeFileSync(path.join(root, '.reviewpakket', naam), 'x');
    expect(pakketNamen(root).toSorted()).toEqual(['a-1234567-fix-abcdef0.md', 'a-1234567.md', 'notes.txt']);
  });
});

describe('agent-samenvoegen/AC-16: landRedenen when the tip of main read throws', () => {
  test('it does not throw: thrown message, AC-14 unreadable reason, then AC-15 reason', () => {
    const w = wereld(SCHOON);
    w[`repos/${REPO}/branches/main`] = new Error('boom: main unreachable');
    expect(land(w, { pakketten: [] }).redenen).toEqual(['boom: main unreachable', ONLEESBAAR, GEEN_PAKKET]);
  });

  test('with a matching package only the thrown message and the AC-14 reason remain', () => {
    const w = wereld(SCHOON);
    w[`repos/${REPO}/branches/main`] = new Error('boom: main unreachable');
    expect(land(w).redenen).toEqual(['boom: main unreachable', ONLEESBAAR]);
  });
});

describe('agent-samenvoegen/AC-15: reviewRedenen with an invalid head', () => {
  test.each([
    ['', 'feat-x-.md'],
    ['abc', 'feat-x-abc.md'],
    ['abc1234', 'feat-x-abc1234.md'],
  ])('head %j is refused although %s is listed', (head, naam) => {
    expect(reviewRedenen(head, 'feat/x', [naam])).toEqual([
      `no review package for the head ${head.slice(0, 7)} on feat/x: review this head first (#1517)`,
    ]);
  });
});

describe('agent-samenvoegen/AC-14: hardeRedenen with a malformed previous_filename', () => {
  test.each([[42], [{}], [['a']], [true], ['']])('previous_filename %j gives only the unreadable reason', (vorige) => {
    expect(hard([{ filename: 'src/web/x.ts', previous_filename: vorige, status: 'renamed' }])).toEqual([ONLEESBAAR]);
  });
});

// floor-gate/AC-5: the landing script compares no list of its own; a PR that drops an entry touches .kit/floor.json and a
// PR that touches the gate itself touches a floor file, so each gets the floor refusal.
describe('floor-gate/AC-5: hardeRedenen, the floor gate', () => {
  test('floor-gate/AC-5: a PR that drops an entry (touches .kit/floor.json) gets the floor refusal', () => {
    expect(hard([wijzig('.kit/floor.json')])).toEqual([vloerReden('.kit/floor.json')]);
  });

  test('floor-gate/AC-5: a PR that touches scripts/kit/floor-gate.mjs gets the floor refusal', () => {
    expect(hard([wijzig('scripts/kit/floor-gate.mjs')])).toEqual([vloerReden('scripts/kit/floor-gate.mjs')]);
  });

  test('floor-gate/AC-5: a drop together with the gate script gets one refusal naming both files', () => {
    const reden = hard([wijzig('scripts/kit/floor-gate.mjs'), wijzig('.kit/floor.json')]);
    expect(reden).toHaveLength(1);
    expect(reden[0]).toContain('scripts/kit/floor-gate.mjs');
    expect(reden[0]).toContain('.kit/floor.json');
  });
});
