import { describe, expect, test } from 'vitest';
import { specStatusTouched } from '../../scripts/kit/merge-door.mjs';
import { judgeMerge } from '../../scripts/kit/pr-merge.mjs';
import { fresh, newPaths } from '../rails/path-table-kit.ts';

// agent-samenvoegen/AC-12: a changed status line of a spec is always an owner decision. Unit tests on
// `specStatusTouched(item)` (scripts/kit/merge-door.mjs) and via `judgeMerge` with a fake API per endpoint (like
// test/scripts/pr-merge-path-table.test.ts).
const REPO = 'BramLambertJansen/template';
const HEAD = 'a'.repeat(40);
const MAIN = 'b'.repeat(40);
const ACTIONS = 15368;
const REQUIRED = ['gate:fast', 'check-core'];
const FILES = `repos/${REPO}/pulls/7/files`;
const CANNOT_READ = 'the files of the PR or the path table on main cannot be read: the owner lands it';
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64');

const PATCH_STATUS = '@@ -1,4 +1,4 @@\n ---\n-status: voorstel\n+status: goedgekeurd # #796\n namespace: x';
const PATCH_TEXT = '@@ -10,3 +10,3 @@\n context\n-old sentence\n+new sentence';

describe('agent-samenvoegen/AC-12 specStatusTouched (a): the patch', () => {
  test('agent-samenvoegen/AC-12: an added status line in a spec is touched', () => {
    expect(
      specStatusTouched({
        filename: 'docs/specs/x.md',
        status: 'modified',
        changes: 2,
        patch: '@@ -1 +1 @@\n+status: voorstel',
      }),
    ).toBe(true);
  });

  test('agent-samenvoegen/AC-12: a removed status line is touched', () => {
    expect(
      specStatusTouched({
        filename: 'docs/specs/x.md',
        status: 'modified',
        changes: 1,
        patch: '@@ -1 +0,0 @@\n-status: gebouwd',
      }),
    ).toBe(true);
  });

  test('agent-samenvoegen/AC-12: a change of status and the comment # #<PR> in one patch is touched', () => {
    expect(
      specStatusTouched({ filename: 'docs/specs/x.md', status: 'modified', changes: 2, patch: PATCH_STATUS }),
    ).toBe(true);
  });

  test('agent-samenvoegen/AC-12: changing only the comment # #<PR> on the status line is touched', () => {
    const patch = '@@ -1,3 +1,3 @@\n-status: goedgekeurd # #700\n+status: goedgekeurd # #796\n namespace: x';
    expect(specStatusTouched({ filename: 'docs/specs/x.md', status: 'modified', changes: 2, patch })).toBe(true);
  });

  test('agent-samenvoegen/AC-12: the header lines +++ and --- do not count', () => {
    const patch = '--- a/docs/specs/x.md\n+++ b/docs/specs/x.md\n@@ -10,3 +10,3 @@\n-old sentence\n+new sentence';
    expect(specStatusTouched({ filename: 'docs/specs/x.md', status: 'modified', changes: 2, patch })).toBe(false);
  });

  test('agent-samenvoegen/AC-12: a status line as a context line (space before it) does not count', () => {
    const patch = '@@ -1,4 +1,4 @@\n status: goedgekeurd\n namespace: x\n-old sentence\n+new sentence';
    expect(specStatusTouched({ filename: 'docs/specs/x.md', status: 'modified', changes: 2, patch })).toBe(false);
  });

  test('agent-samenvoegen/AC-12: a text change without a status line does not touch the spec', () => {
    expect(specStatusTouched({ filename: 'docs/specs/x.md', status: 'modified', changes: 2, patch: PATCH_TEXT })).toBe(
      false,
    );
  });

  test('agent-samenvoegen/AC-12: a status line in a non-.md file in a spec directory does not count', () => {
    expect(
      specStatusTouched({ filename: 'docs/specs/x.txt', status: 'modified', changes: 1, patch: '+status: voorstel' }),
    ).toBe(false);
  });

  test('agent-samenvoegen/AC-12: a status line in a .md outside the spec directories does not count', () => {
    expect(
      specStatusTouched({ filename: 'docs/adr/0001-x.md', status: 'modified', changes: 1, patch: '+status: voorstel' }),
    ).toBe(false);
    expect(
      specStatusTouched({
        filename: 'src/docs/specs/x.md',
        status: 'modified',
        changes: 1,
        patch: '+status: voorstel',
      }),
    ).toBe(false);
  });

  test('agent-samenvoegen/AC-12: docs/template/specs/ also counts as a spec directory', () => {
    expect(
      specStatusTouched({
        filename: 'docs/template/specs/x.md',
        status: 'modified',
        changes: 1,
        patch: '+status: voorstel',
      }),
    ).toBe(true);
  });

  test('agent-samenvoegen/AC-12: a spec under a subdirectory of docs/specs/ counts as a spec', () => {
    expect(
      specStatusTouched({ filename: 'docs/specs/sub/x.md', status: 'added', changes: 1, patch: '+status: voorstel' }),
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
    expect(specStatusTouched(item)).toBe(true);
  });
});

describe('agent-samenvoegen/AC-12 specStatusTouched (b): no patch', () => {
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
  ])('agent-samenvoegen/AC-12: %s is touched', (_name, item) => {
    expect(specStatusTouched(item)).toBe(true);
  });

  test('agent-samenvoegen/AC-12: without a patch and with changes 0 a spec is not touched', () => {
    expect(specStatusTouched({ filename: 'docs/specs/x.md', status: 'modified', changes: 0 })).toBe(false);
    expect(specStatusTouched({ filename: 'docs/specs/x.md', status: 'modified', changes: 0, patch: null })).toBe(false);
  });

  test('agent-samenvoegen/AC-12: a non-spec without a patch is never touched', () => {
    expect(specStatusTouched({ filename: 'src/web/x.tsx', status: 'modified', changes: 900 })).toBe(false);
    expect(specStatusTouched({ filename: 'docs/specs/x.txt', status: 'modified', changes: 900, patch: null })).toBe(
      false,
    );
  });
});

describe('agent-samenvoegen/AC-12 specStatusTouched (c): across the spec boundary', () => {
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
  ])('agent-samenvoegen/AC-12: %s with changes 0 is touched', (_name, item) => {
    expect(specStatusTouched(item)).toBe(true);
  });

  test('agent-samenvoegen/AC-12: renaming within docs/specs/ without a change does not touch the spec', () => {
    expect(
      specStatusTouched({
        filename: 'docs/specs/b.md',
        previous_filename: 'docs/specs/a.md',
        status: 'renamed',
        changes: 0,
      }),
    ).toBe(false);
  });

  test('agent-samenvoegen/AC-12: renaming within the spec directories (both sides spec) without a change does not touch it', () => {
    expect(
      specStatusTouched({
        filename: 'docs/template/specs/a.md',
        previous_filename: 'docs/specs/a.md',
        status: 'renamed',
        changes: 0,
      }),
    ).toBe(false);
  });

  test('agent-samenvoegen/AC-12: renaming outside the spec directories touches nothing', () => {
    expect(
      specStatusTouched({ filename: 'docs/b.md', previous_filename: 'docs/a.md', status: 'renamed', changes: 0 }),
    ).toBe(false);
  });
});

type World = Record<string, unknown>;

const check = (name: string, sha: string) => ({
  id: 1,
  name,
  head_sha: sha,
  status: 'completed',
  conclusion: 'success',
  app: { id: ACTIONS },
});

function world(gates: unknown, files: unknown): World {
  return {
    [`repos/${REPO}/branches/main`]: { commit: { sha: MAIN } },
    [`repos/${REPO}/contents/.claude/gates.json?ref=${MAIN}`]: { content: b64(gates) },
    [`repos/${REPO}/contents/.claude/decisions.json?ref=${MAIN}`]: { content: b64({ requiredChecks: REQUIRED }) },
    [`repos/${REPO}/pulls/7`]: {
      state: 'open',
      draft: false,
      base: { ref: 'main' },
      head: { sha: HEAD, repo: { full_name: REPO } },
    },
    [`repos/${REPO}/contents/.claude/gates.app.json?ref=${MAIN}`]: new Error('gh: Not Found (HTTP 404)'),
    [FILES]: files,
    [`repos/${REPO}/commits/${HEAD}/check-runs`]: { check_runs: REQUIRED.map((n) => check(n, HEAD)) },
    [`repos/${REPO}/commits/${MAIN}/check-runs?filter=all`]: { check_runs: [check('gate:fast', MAIN)] },
  };
}

function withCount(w: World) {
  const calls: string[] = [];
  const api = (endpoint: string) => {
    const key = endpoint.replace(/[?&]per_page=100&page=\d+$/, '');
    calls.push(key);
    if (!(key in w)) throw new Error(`unknown endpoint ${key}`);
    const answer = w[key];
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return { api, calls };
}

const reasons = (w: World) => judgeMerge(withCount(w).api, { repo: REPO, number: 7, head: HEAD }).reasons;

// App mode: a path table without `maintenance`; `docs/**` has decision agent, so a spec is free for the path check.
const APP = fresh();
// Template mode: with `maintenance` of this repository, and `docs/specs/**` as owner path (as the spec names it).
const TEMPLATE = {
  ...fresh({ ...newPaths(), 'docs/specs/**': { besluit: 'eigenaar' } }),
  maintenance: { repository: REPO },
};

const spec = (filename: string, patch: string | null = '+status: goedgekeurd') => ({
  filename,
  status: 'modified',
  changes: 1,
  ...(patch === null ? {} : { patch }),
});

const SPEC_REASON = (paths: string) => `changes the status line of a spec (${paths}): the owner lands it`;

describe('agent-samenvoegen/AC-12 judgeMerge', () => {
  test('agent-samenvoegen/AC-12: app, only a spec with +status: goedgekeurd gives exactly the spec reason', () => {
    expect(reasons(world(APP, [spec('docs/specs/x.md')]))).toEqual([SPEC_REASON('docs/specs/x.md')]);
  });

  test('agent-samenvoegen/AC-12: app, a spec without a status line in the patch gives no reasons', () => {
    expect(reasons(world(APP, [spec('docs/specs/x.md', PATCH_TEXT)]))).toEqual([]);
  });

  test('agent-samenvoegen/AC-12: app, a spec with status as a context line gives no reasons', () => {
    expect(reasons(world(APP, [spec('docs/specs/x.md', ' status: goedgekeurd\n+new sentence')]))).toEqual([]);
  });

  test('agent-samenvoegen/AC-12: app, back to voorstel and only the # #<PR> comment also give the spec reason', () => {
    const back = spec('docs/specs/a.md', '-status: gebouwd\n+status: voorstel');
    const comment = spec('docs/specs/b.md', '-status: goedgekeurd # #1\n+status: goedgekeurd # #2');
    expect(reasons(world(APP, [back, comment]))).toEqual([SPEC_REASON('docs/specs/a.md, docs/specs/b.md')]);
  });

  test('agent-samenvoegen/AC-12: app, a spec without a patch (too large) and changes > 0 gives the spec reason', () => {
    expect(reasons(world(APP, [spec('docs/specs/x.md', null)]))).toEqual([SPEC_REASON('docs/specs/x.md')]);
  });

  test('agent-samenvoegen/AC-12: app, a spec that enters the directory (rename, changes 0) gives the spec reason', () => {
    const item = { filename: 'docs/specs/x.md', previous_filename: 'docs/vrij/x.md', status: 'renamed', changes: 0 };
    expect(reasons(world(APP, [item]))).toEqual([SPEC_REASON('docs/specs/x.md')]);
  });

  test('agent-samenvoegen/AC-12: app, a renamed spec within docs/specs/ without a change gives no reasons', () => {
    const item = { filename: 'docs/specs/b.md', previous_filename: 'docs/specs/a.md', status: 'renamed', changes: 0 };
    expect(reasons(world(APP, [item]))).toEqual([]);
  });

  test('agent-samenvoegen/AC-12: a spec next to free code gives only the spec reason, naming only the spec path', () => {
    const files = [{ filename: 'src/web/x.tsx', status: 'modified', changes: 3, patch: '+x' }, spec('docs/specs/x.md')];
    expect(reasons(world(APP, files))).toEqual([SPEC_REASON('docs/specs/x.md')]);
  });

  test('agent-samenvoegen/AC-12: more than five specs names five and ends with , and <n> more', () => {
    const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((n) => `docs/specs/${n}.md`);
    const out = reasons(
      world(
        APP,
        names.map((n) => spec(n)),
      ),
    );

    expect(out).toEqual([SPEC_REASON(`${names.slice(0, 5).join(', ')}, and 2 more`)]);
  });

  test('agent-samenvoegen/AC-12: exactly five specs names them all without , and more', () => {
    const names = ['a', 'b', 'c', 'd', 'e'].map((n) => `docs/specs/${n}.md`);

    expect(
      reasons(
        world(
          APP,
          names.map((n) => spec(n)),
        ),
      ),
    ).toEqual([SPEC_REASON(names.join(', '))]);
  });

  test('agent-samenvoegen/AC-12: filename is deduplicated in the order of the list', () => {
    const files = [spec('docs/specs/b.md'), spec('docs/specs/a.md'), spec('docs/specs/b.md')];

    expect(reasons(world(APP, files))).toEqual([SPEC_REASON('docs/specs/b.md, docs/specs/a.md')]);
  });

  test('agent-samenvoegen/AC-12: the file list is requested exactly once', () => {
    const { api, calls } = withCount(world(APP, [spec('docs/specs/x.md'), spec('docs/specs/y.md')]));

    judgeMerge(api, { repo: REPO, number: 7, head: HEAD });

    expect(calls.filter((e) => e.startsWith(`repos/${REPO}/pulls/7/files`))).toEqual([FILES]);
  });

  test('agent-samenvoegen/AC-12: an unreadable list gives only the reason of AC-3, no spec reason', () => {
    const w = world(APP, new Error('GitHub is not readable'));

    expect(reasons(w)).toEqual([CANNOT_READ]);
  });

  test('agent-samenvoegen/AC-12: a file without filename gives only the reason of AC-3', () => {
    expect(reasons(world(APP, [{ status: 'modified', changes: 1, patch: '+status: voorstel' }]))).toEqual([
      CANNOT_READ,
    ]);
  });

  test('agent-samenvoegen/AC-12: template, a spec PR gives both reasons: first the path check, then the spec status', () => {
    expect(reasons(world(TEMPLATE, [spec('docs/specs/x.md')]))).toEqual([
      'touches a protected path (docs/specs/x.md): the owner lands it',
      SPEC_REASON('docs/specs/x.md'),
    ]);
  });

  test('agent-samenvoegen/AC-12: template, a spec without a status line gives only the path check', () => {
    expect(reasons(world(TEMPLATE, [spec('docs/specs/x.md', PATCH_TEXT)]))).toEqual([
      'touches a protected path (docs/specs/x.md): the owner lands it',
    ]);
  });

  test('agent-samenvoegen/AC-12: the spec reason comes next to a failed check, without the write action of an empty list', () => {
    const w = world(APP, [spec('docs/specs/x.md')]);
    w[`repos/${REPO}/commits/${HEAD}/check-runs`] = { check_runs: [] };

    const out = reasons(w);

    expect(out[0]).toBe(SPEC_REASON('docs/specs/x.md'));
    expect(out.length).toBeGreaterThan(1);
  });
});
