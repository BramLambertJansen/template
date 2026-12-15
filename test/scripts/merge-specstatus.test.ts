import { describe, expect, test } from 'vitest';
import { specStatusGeraakt } from '../../scripts/kit/merge-door.mjs';
import { beoordeelMerge } from '../../scripts/kit/pr-merge.mjs';
import { nieuw, nieuwePaden } from '../rails/padtabel-kit';

// agent-samenvoegen/AC-12: a changed status line of a spec is always an owner decision. Unit tests on
// `specStatusGeraakt(item)` (scripts/kit/merge-door.mjs) and via `beoordeelMerge` with a fake API per endpoint (like
// test/scripts/pr-merge-padtabel.test.ts).
const REPO = 'BramLambertJansen/template';
const HEAD = 'a'.repeat(40);
const MAIN = 'b'.repeat(40);
const ACTIONS = 15368;
const VEREIST = ['gate:fast', 'check-core'];
const FILES = `repos/${REPO}/pulls/7/files`;
const NIET_TE_LEZEN = 'the files of the PR or the path table on main cannot be read: the owner lands it';
const b64 = (waarde: unknown) => Buffer.from(JSON.stringify(waarde)).toString('base64');

const PATCH_STATUS = '@@ -1,4 +1,4 @@\n ---\n-status: voorstel\n+status: goedgekeurd # #796\n namespace: x';
const PATCH_TEKST = '@@ -10,3 +10,3 @@\n context\n-old sentence\n+new sentence';

describe('agent-samenvoegen/AC-12 specStatusGeraakt (a): the patch', () => {
  test('agent-samenvoegen/AC-12: an added status line in a spec is touched', () => {
    expect(
      specStatusGeraakt({
        filename: 'docs/specs/x.md',
        status: 'modified',
        changes: 2,
        patch: '@@ -1 +1 @@\n+status: voorstel',
      }),
    ).toBe(true);
  });

  test('agent-samenvoegen/AC-12: a removed status line is touched', () => {
    expect(
      specStatusGeraakt({
        filename: 'docs/specs/x.md',
        status: 'modified',
        changes: 1,
        patch: '@@ -1 +0,0 @@\n-status: gebouwd',
      }),
    ).toBe(true);
  });

  test('agent-samenvoegen/AC-12: a change of status and the comment # #<PR> in one patch is touched', () => {
    expect(
      specStatusGeraakt({ filename: 'docs/specs/x.md', status: 'modified', changes: 2, patch: PATCH_STATUS }),
    ).toBe(true);
  });

  test('agent-samenvoegen/AC-12: changing only the comment # #<PR> on the status line is touched', () => {
    const patch = '@@ -1,3 +1,3 @@\n-status: goedgekeurd # #700\n+status: goedgekeurd # #796\n namespace: x';
    expect(specStatusGeraakt({ filename: 'docs/specs/x.md', status: 'modified', changes: 2, patch })).toBe(true);
  });

  test('agent-samenvoegen/AC-12: the header lines +++ and --- do not count', () => {
    const patch = '--- a/docs/specs/x.md\n+++ b/docs/specs/x.md\n@@ -10,3 +10,3 @@\n-old sentence\n+new sentence';
    expect(specStatusGeraakt({ filename: 'docs/specs/x.md', status: 'modified', changes: 2, patch })).toBe(false);
  });

  test('agent-samenvoegen/AC-12: a status line as a context line (space before it) does not count', () => {
    const patch = '@@ -1,4 +1,4 @@\n status: goedgekeurd\n namespace: x\n-old sentence\n+new sentence';
    expect(specStatusGeraakt({ filename: 'docs/specs/x.md', status: 'modified', changes: 2, patch })).toBe(false);
  });

  test('agent-samenvoegen/AC-12: a text change without a status line does not touch the spec', () => {
    expect(specStatusGeraakt({ filename: 'docs/specs/x.md', status: 'modified', changes: 2, patch: PATCH_TEKST })).toBe(
      false,
    );
  });

  test('agent-samenvoegen/AC-12: a status line in a non-.md file in a spec directory does not count', () => {
    expect(
      specStatusGeraakt({ filename: 'docs/specs/x.txt', status: 'modified', changes: 1, patch: '+status: voorstel' }),
    ).toBe(false);
  });

  test('agent-samenvoegen/AC-12: a status line in a .md outside the spec directories does not count', () => {
    expect(
      specStatusGeraakt({ filename: 'docs/adr/0001-x.md', status: 'modified', changes: 1, patch: '+status: voorstel' }),
    ).toBe(false);
    expect(
      specStatusGeraakt({
        filename: 'src/docs/specs/x.md',
        status: 'modified',
        changes: 1,
        patch: '+status: voorstel',
      }),
    ).toBe(false);
  });

  test('agent-samenvoegen/AC-12: docs/template/specs/ also counts as a spec directory', () => {
    expect(
      specStatusGeraakt({
        filename: 'docs/template/specs/x.md',
        status: 'modified',
        changes: 1,
        patch: '+status: voorstel',
      }),
    ).toBe(true);
  });

  test('agent-samenvoegen/AC-12: a spec under a subdirectory of docs/specs/ counts as a spec', () => {
    expect(
      specStatusGeraakt({ filename: 'docs/specs/sub/x.md', status: 'added', changes: 1, patch: '+status: voorstel' }),
    ).toBe(true);
  });

  test('agent-samenvoegen/AC-12: previous_filename as a spec path with a status line in the patch is touched', () => {
    const item = {
      filename: 'docs/specs/nieuw.md',
      previous_filename: 'docs/specs/oud.md',
      status: 'renamed',
      changes: 2,
      patch: '-status: voorstel\n+status: goedgekeurd',
    };
    expect(specStatusGeraakt(item)).toBe(true);
  });
});

describe('agent-samenvoegen/AC-12 specStatusGeraakt (b): no patch', () => {
  test.each([
    ['patch missing, changes 5', { filename: 'docs/specs/x.md', status: 'modified', changes: 5 }],
    ['patch null, changes 5', { filename: 'docs/specs/x.md', status: 'modified', changes: 5, patch: null }],
    ['patch missing, changes missing', { filename: 'docs/specs/x.md', status: 'modified' }],
    ['patch null, changes missing', { filename: 'docs/specs/x.md', status: 'modified', patch: null }],
    ['patch missing, changes is the string "0"', { filename: 'docs/specs/x.md', status: 'modified', changes: '0' }],
    ['patch missing, changes null', { filename: 'docs/specs/x.md', status: 'modified', changes: null }],
    [
      'docs/template/specs, patch null, changes 3',
      { filename: 'docs/template/specs/x.md', status: 'modified', changes: 3, patch: null },
    ],
  ])('agent-samenvoegen/AC-12: %s is touched', (_naam, item) => {
    expect(specStatusGeraakt(item)).toBe(true);
  });

  test('agent-samenvoegen/AC-12: without a patch and with changes 0 a spec is not touched', () => {
    expect(specStatusGeraakt({ filename: 'docs/specs/x.md', status: 'modified', changes: 0 })).toBe(false);
    expect(specStatusGeraakt({ filename: 'docs/specs/x.md', status: 'modified', changes: 0, patch: null })).toBe(false);
  });

  test('agent-samenvoegen/AC-12: a non-spec without a patch is never touched', () => {
    expect(specStatusGeraakt({ filename: 'src/web/x.tsx', status: 'modified', changes: 900 })).toBe(false);
    expect(specStatusGeraakt({ filename: 'docs/specs/x.txt', status: 'modified', changes: 900, patch: null })).toBe(
      false,
    );
  });
});

describe('agent-samenvoegen/AC-12 specStatusGeraakt (c): across the spec boundary', () => {
  test.each([
    [
      'spec leaves docs/specs/ (renamed)',
      { filename: 'docs/archief/x.md', previous_filename: 'docs/specs/x.md', status: 'renamed', changes: 0 },
    ],
    [
      'spec enters docs/specs/ (renamed)',
      { filename: 'docs/specs/x.md', previous_filename: 'docs/archief/x.md', status: 'renamed', changes: 0 },
    ],
    [
      'spec enters docs/specs/ (copied)',
      { filename: 'docs/specs/x.md', previous_filename: 'docs/vrij.md', status: 'copied', changes: 0 },
    ],
    [
      'spec leaves docs/template/specs/ (copied)',
      { filename: 'docs/vrij.md', previous_filename: 'docs/template/specs/x.md', status: 'copied', changes: 0 },
    ],
    [
      'spec enters docs/template/specs/ (renamed)',
      { filename: 'docs/template/specs/x.md', previous_filename: 'docs/x.md', status: 'renamed', changes: 0 },
    ],
    [
      'spec becomes a non-.md (renamed)',
      { filename: 'docs/specs/x.txt', previous_filename: 'docs/specs/x.md', status: 'renamed', changes: 0 },
    ],
  ])('agent-samenvoegen/AC-12: %s with changes 0 is touched', (_naam, item) => {
    expect(specStatusGeraakt(item)).toBe(true);
  });

  test('agent-samenvoegen/AC-12: renaming within docs/specs/ without a change does not touch the spec', () => {
    expect(
      specStatusGeraakt({
        filename: 'docs/specs/b.md',
        previous_filename: 'docs/specs/a.md',
        status: 'renamed',
        changes: 0,
      }),
    ).toBe(false);
  });

  test('agent-samenvoegen/AC-12: renaming within the spec directories (both sides spec) without a change does not touch it', () => {
    expect(
      specStatusGeraakt({
        filename: 'docs/template/specs/a.md',
        previous_filename: 'docs/specs/a.md',
        status: 'renamed',
        changes: 0,
      }),
    ).toBe(false);
  });

  test('agent-samenvoegen/AC-12: renaming outside the spec directories touches nothing', () => {
    expect(
      specStatusGeraakt({ filename: 'docs/b.md', previous_filename: 'docs/a.md', status: 'renamed', changes: 0 }),
    ).toBe(false);
  });
});

type Wereld = Record<string, unknown>;

const check = (name: string, sha: string) => ({
  id: 1,
  name,
  head_sha: sha,
  status: 'completed',
  conclusion: 'success',
  app: { id: ACTIONS },
});

function wereld(gates: unknown, files: unknown): Wereld {
  return {
    [`repos/${REPO}/branches/main`]: { commit: { sha: MAIN } },
    [`repos/${REPO}/contents/.claude/gates.json?ref=${MAIN}`]: { content: b64(gates) },
    [`repos/${REPO}/contents/.claude/decisions.json?ref=${MAIN}`]: { content: b64({ requiredChecks: VEREIST }) },
    [`repos/${REPO}/pulls/7`]: {
      state: 'open',
      draft: false,
      base: { ref: 'main' },
      head: { sha: HEAD, repo: { full_name: REPO } },
    },
    [`repos/${REPO}/contents/.claude/gates.app.json?ref=${MAIN}`]: new Error('gh: Not Found (HTTP 404)'),
    [FILES]: files,
    [`repos/${REPO}/commits/${HEAD}/check-runs`]: { check_runs: VEREIST.map((n) => check(n, HEAD)) },
    [`repos/${REPO}/commits/${MAIN}/check-runs?filter=all`]: { check_runs: [check('gate:fast', MAIN)] },
  };
}

function metTelling(w: Wereld) {
  const aanroepen: string[] = [];
  const api = (endpoint: string) => {
    const sleutel = endpoint.replace(/[?&]per_page=100&page=\d+$/, '');
    aanroepen.push(sleutel);
    if (!(sleutel in w)) throw new Error(`unknown endpoint ${sleutel}`);
    const antwoord = w[sleutel];
    if (antwoord instanceof Error) throw antwoord;
    return antwoord;
  };
  return { api, aanroepen };
}

const redenen = (w: Wereld) => beoordeelMerge(metTelling(w).api, { repo: REPO, nummer: 7, head: HEAD }).redenen;

// App mode: a path table without `onderhoud`; `docs/**` has decision agent, so a spec is free for the path check.
const APP = nieuw();
// Template mode: with `onderhoud` of this repository, and `docs/specs/**` as owner path (as the spec names it).
const TEMPLATE = {
  ...nieuw({ ...nieuwePaden(), 'docs/specs/**': { besluit: 'eigenaar' } }),
  onderhoud: { repository: REPO },
};

const spec = (filename: string, patch: string | null = '+status: goedgekeurd') => ({
  filename,
  status: 'modified',
  changes: 1,
  ...(patch === null ? {} : { patch }),
});

const SPEC_REDEN = (paden: string) => `changes the status line of a spec (${paden}): the owner lands it`;

describe('agent-samenvoegen/AC-12 beoordeelMerge', () => {
  test('agent-samenvoegen/AC-12: app, only a spec with +status: goedgekeurd gives exactly the spec reason', () => {
    expect(redenen(wereld(APP, [spec('docs/specs/x.md')]))).toEqual([SPEC_REDEN('docs/specs/x.md')]);
  });

  test('agent-samenvoegen/AC-12: app, a spec without a status line in the patch gives no reasons', () => {
    expect(redenen(wereld(APP, [spec('docs/specs/x.md', PATCH_TEKST)]))).toEqual([]);
  });

  test('agent-samenvoegen/AC-12: app, a spec with status as a context line gives no reasons', () => {
    expect(redenen(wereld(APP, [spec('docs/specs/x.md', ' status: goedgekeurd\n+new sentence')]))).toEqual([]);
  });

  test('agent-samenvoegen/AC-12: app, back to voorstel and only the # #<PR> comment also give the spec reason', () => {
    const terug = spec('docs/specs/a.md', '-status: gebouwd\n+status: voorstel');
    const commentaar = spec('docs/specs/b.md', '-status: goedgekeurd # #1\n+status: goedgekeurd # #2');
    expect(redenen(wereld(APP, [terug, commentaar]))).toEqual([SPEC_REDEN('docs/specs/a.md, docs/specs/b.md')]);
  });

  test('agent-samenvoegen/AC-12: app, a spec without a patch (too large) and changes > 0 gives the spec reason', () => {
    expect(redenen(wereld(APP, [spec('docs/specs/x.md', null)]))).toEqual([SPEC_REDEN('docs/specs/x.md')]);
  });

  test('agent-samenvoegen/AC-12: app, a spec that enters the directory (rename, changes 0) gives the spec reason', () => {
    const item = { filename: 'docs/specs/x.md', previous_filename: 'docs/vrij/x.md', status: 'renamed', changes: 0 };
    expect(redenen(wereld(APP, [item]))).toEqual([SPEC_REDEN('docs/specs/x.md')]);
  });

  test('agent-samenvoegen/AC-12: app, a renamed spec within docs/specs/ without a change gives no reasons', () => {
    const item = { filename: 'docs/specs/b.md', previous_filename: 'docs/specs/a.md', status: 'renamed', changes: 0 };
    expect(redenen(wereld(APP, [item]))).toEqual([]);
  });

  test('agent-samenvoegen/AC-12: a spec next to free code gives only the spec reason, naming only the spec path', () => {
    const files = [{ filename: 'src/web/x.tsx', status: 'modified', changes: 3, patch: '+x' }, spec('docs/specs/x.md')];
    expect(redenen(wereld(APP, files))).toEqual([SPEC_REDEN('docs/specs/x.md')]);
  });

  test('agent-samenvoegen/AC-12: more than five specs names five and ends with , and <n> more', () => {
    const namen = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((n) => `docs/specs/${n}.md`);
    const uit = redenen(
      wereld(
        APP,
        namen.map((n) => spec(n)),
      ),
    );

    expect(uit).toEqual([SPEC_REDEN(`${namen.slice(0, 5).join(', ')}, and 2 more`)]);
  });

  test('agent-samenvoegen/AC-12: exactly five specs names them all without , and more', () => {
    const namen = ['a', 'b', 'c', 'd', 'e'].map((n) => `docs/specs/${n}.md`);

    expect(
      redenen(
        wereld(
          APP,
          namen.map((n) => spec(n)),
        ),
      ),
    ).toEqual([SPEC_REDEN(namen.join(', '))]);
  });

  test('agent-samenvoegen/AC-12: filename is deduplicated in the order of the list', () => {
    const files = [spec('docs/specs/b.md'), spec('docs/specs/a.md'), spec('docs/specs/b.md')];

    expect(redenen(wereld(APP, files))).toEqual([SPEC_REDEN('docs/specs/b.md, docs/specs/a.md')]);
  });

  test('agent-samenvoegen/AC-12: the file list is requested exactly once', () => {
    const { api, aanroepen } = metTelling(wereld(APP, [spec('docs/specs/x.md'), spec('docs/specs/y.md')]));

    beoordeelMerge(api, { repo: REPO, nummer: 7, head: HEAD });

    expect(aanroepen.filter((e) => e.startsWith(`repos/${REPO}/pulls/7/files`))).toEqual([FILES]);
  });

  test('agent-samenvoegen/AC-12: an unreadable list gives only the reason of AC-3, no spec reason', () => {
    const w = wereld(APP, new Error('GitHub is not readable'));

    expect(redenen(w)).toEqual([NIET_TE_LEZEN]);
  });

  test('agent-samenvoegen/AC-12: a file without filename gives only the reason of AC-3', () => {
    expect(redenen(wereld(APP, [{ status: 'modified', changes: 1, patch: '+status: voorstel' }]))).toEqual([
      NIET_TE_LEZEN,
    ]);
  });

  test('agent-samenvoegen/AC-12: template, a spec PR gives both reasons: first the path check, then the spec status', () => {
    expect(redenen(wereld(TEMPLATE, [spec('docs/specs/x.md')]))).toEqual([
      'touches a protected path (docs/specs/x.md): the owner lands it',
      SPEC_REDEN('docs/specs/x.md'),
    ]);
  });

  test('agent-samenvoegen/AC-12: template, a spec without a status line gives only the path check', () => {
    expect(redenen(wereld(TEMPLATE, [spec('docs/specs/x.md', PATCH_TEKST)]))).toEqual([
      'touches a protected path (docs/specs/x.md): the owner lands it',
    ]);
  });

  test('agent-samenvoegen/AC-12: the spec reason comes next to a failed check, without the write action of an empty list', () => {
    const w = wereld(APP, [spec('docs/specs/x.md')]);
    w[`repos/${REPO}/commits/${HEAD}/check-runs`] = { check_runs: [] };

    const uit = redenen(w);

    expect(uit[0]).toBe(SPEC_REDEN('docs/specs/x.md'));
    expect(uit.length).toBeGreaterThan(1);
  });
});
