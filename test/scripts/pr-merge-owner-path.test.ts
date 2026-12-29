import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { beoordeelMerge, landRedenen } from '../../scripts/kit/pr-merge.mjs';
import { nieuw } from '../rails/padtabel-kit';

// Spec agent-samenvoegen/AC-18: the owner lands a PR with an owner path or a changed spec status line, whatever else holds.
// Fake API like test/scripts/pr-merge-padtabel.test.ts.
const REPO = 'BramLambertJansen/template';
const HEAD = 'a'.repeat(40);
const MAIN = 'b'.repeat(40);
const ACTIONS = 15368;
const VEREIST = ['gate:fast', 'check-core'];
const b64 = (waarde: unknown) => Buffer.from(JSON.stringify(waarde)).toString('base64');

type Wereld = Record<string, unknown>;

const check = (name: string, sha: string, conclusion = 'success') => ({
  id: 1,
  name,
  head_sha: sha,
  status: 'completed',
  conclusion,
  app: { id: ACTIONS },
});

function wereld(bestand: string): Wereld {
  return {
    [`repos/${REPO}/branches/main`]: { commit: { sha: MAIN } },
    [`repos/${REPO}/contents/.claude/gates.json?ref=${MAIN}`]: { content: b64(nieuw()) },
    [`repos/${REPO}/contents/.claude/decisions.json?ref=${MAIN}`]: { content: b64({ requiredChecks: VEREIST }) },
    [`repos/${REPO}/pulls/7`]: {
      state: 'open',
      draft: false,
      base: { ref: 'main' },
      head: { sha: HEAD, repo: { full_name: REPO } },
    },
    [`repos/${REPO}/contents/.claude/gates.app.json?ref=${MAIN}`]: new Error('gh: Not Found (HTTP 404)'),
    [`repos/${REPO}/pulls/7/files`]: [{ filename: bestand, status: 'modified' }],
    [`repos/${REPO}/commits/${HEAD}/check-runs`]: { check_runs: VEREIST.map((n) => check(n, HEAD)) },
    [`repos/${REPO}/commits/${MAIN}/check-runs?filter=all`]: { check_runs: [check('gate:fast', MAIN)] },
  };
}

function api(w: Wereld) {
  return (endpoint: string) => {
    const sleutel = endpoint.replace(/[?&]per_page=100&page=\d+$/, '');
    if (!(sleutel in w)) throw new Error(`unknown endpoint ${sleutel}`);
    const antwoord = w[sleutel];
    if (antwoord instanceof Error) throw antwoord;
    return antwoord;
  };
}

const beoordeel = (w: Wereld, head = HEAD) => beoordeelMerge(api(w), { repo: REPO, nummer: 7, head });
const OWNER_PAD = '.claude/settings.json';
const SPEC = 'docs/template/specs/x.md';
const PATCH_STATUS = '@@ -1,4 +1,4 @@\n ---\n-status: voorstel\n+status: goedgekeurd # #796\n namespace: x';
const pathReason = (paths: string) => `touches a protected path (${paths}): the owner lands it`;
const SPEC_REDEN = `changes the status line of a spec (${SPEC}): the owner lands it`;

function metBestanden(bestanden: Record<string, unknown>[]): Wereld {
  const w = wereld(OWNER_PAD);
  w[`repos/${REPO}/pulls/7/files`] = bestanden;
  return w;
}

describe('agent-samenvoegen/AC-18: an owner path is refused, whatever the date', () => {
  test('a spec status line change is refused, next to its owner path', () => {
    const w = metBestanden([{ filename: SPEC, status: 'modified', changes: 2, patch: PATCH_STATUS }]);
    // the spec path is also an owner path in the table
    expect(beoordeel(w)).toEqual({ redenen: [pathReason(SPEC), SPEC_REDEN] });
  });

  test('a PR with both reasons names both files, then the status line', () => {
    const w = metBestanden([
      { filename: OWNER_PAD, status: 'modified' },
      { filename: SPEC, status: 'modified', changes: 2, patch: PATCH_STATUS },
    ]);
    expect(beoordeel(w)).toEqual({ redenen: [pathReason(`${OWNER_PAD}, ${SPEC}`), SPEC_REDEN] });
  });

  test('a PR without protected paths gives no reason and no notice', () => {
    expect(beoordeel(wereld('src/web/x.tsx'))).toEqual({ redenen: [] });
  });

  test('an owner path is refused', () => {
    expect(beoordeel(wereld(OWNER_PAD))).toEqual({ redenen: [pathReason(OWNER_PAD)] });
  });
});

describe('agent-samenvoegen/AC-18: an owner path next to another refusal', () => {
  test('red required check on the head', () => {
    const w = wereld(OWNER_PAD);
    w[`repos/${REPO}/commits/${HEAD}/check-runs`] = {
      check_runs: [check('gate:fast', HEAD, 'failure'), check('check-core', HEAD)],
    };
    expect(beoordeel(w)).toEqual({ redenen: [pathReason(OWNER_PAD), expect.stringMatching(/gate:fast/)] });
  });

  test('draft PR', () => {
    const w = wereld(OWNER_PAD);
    w[`repos/${REPO}/pulls/7`] = {
      state: 'open',
      draft: true,
      base: { ref: 'main' },
      head: { sha: HEAD, repo: { full_name: REPO } },
    };
    expect(beoordeel(w)).toEqual({ redenen: [expect.stringMatching(/the PR is a draft/), pathReason(OWNER_PAD)] });
  });

  test('stale head', () => {
    const w = wereld(OWNER_PAD);
    const ander = 'c'.repeat(40);
    w[`repos/${REPO}/commits/${ander}/check-runs`] = { check_runs: VEREIST.map((n) => check(n, ander)) };
    expect(beoordeel(w, ander)).toEqual({
      redenen: [expect.stringMatching(/is not the local HEAD/), pathReason(OWNER_PAD)],
    });
  });

  test('fork', () => {
    const w = wereld(OWNER_PAD);
    w[`repos/${REPO}/pulls/7`] = {
      state: 'open',
      draft: false,
      base: { ref: 'main' },
      head: { sha: HEAD, repo: { full_name: 'someone/fork' } },
    };
    expect(beoordeel(w)).toEqual({ redenen: [expect.stringMatching(/\(fork\)/), pathReason(OWNER_PAD)] });
  });

  test('red main', () => {
    const w = wereld(OWNER_PAD);
    w[`repos/${REPO}/commits/${MAIN}/check-runs?filter=all`] = { check_runs: [check('gate:fast', MAIN, 'failure')] };
    expect(beoordeel(w)).toEqual({ redenen: [pathReason(OWNER_PAD), expect.stringMatching(/main is not green/)] });
  });

  test('mode on main is not niet-kritiek', () => {
    const w = wereld(OWNER_PAD);
    w[`repos/${REPO}/contents/.claude/gates.json?ref=${MAIN}`] = { content: b64({ ...nieuw(), merge: 'eigenaar' }) };
    expect(beoordeel(w)).toEqual({ redenen: ['the mode on main is not "niet-kritiek": the owner lands it'] });
  });

  test('an unreadable file list still refuses', () => {
    const w = wereld(OWNER_PAD);
    w[`repos/${REPO}/pulls/7/files`] = new Error('boom');
    expect(beoordeel(w)).toEqual({
      redenen: ['the files of the PR or the path table on main cannot be read: the owner lands it'],
    });
  });
});

// The table "What refuses and what lands" of the spec, on `landRedenen` with the path table of this repository: the
// fixture `nieuw()` protects fewer paths.
const readJson = (file: string): unknown =>
  JSON.parse(readFileSync(path.join(import.meta.dirname, '../..', file), 'utf8'));
const GATES = readJson('.claude/gates.json');
const FLOOR = readJson('.kit/floor.json');
/** The same table without `onderhoud`: an app. */
const APP_GATES =
  typeof GATES === 'object' && GATES !== null
    ? Object.fromEntries(Object.entries(GATES).filter(([key]) => key !== 'onderhoud'))
    : {};

const PACKAGE = [`feat-x-${HEAD.slice(0, 7)}.md`];
const statusReden = (file: string) => `changes the status line of a spec (${file}): the owner lands it`;
const floorReden = (file: string) => `touches a floor file (${file}): the owner lands it`;
const testReden = (file: string) => `deletes a test (${file}): the owner lands it`;
const settingsReden = (file: string) => `changes settings, hooks or workflows (${file}): the owner lands it`;
const PATCH_TEXT = '@@ -10,3 +10,3 @@\n context\n-old words\n+new words\n context';

const modified = (filename: string) => ({ filename, status: 'modified' });

function land(file: Record<string, unknown>, gates: unknown = GATES) {
  const w = wereld(OWNER_PAD);
  w[`repos/${REPO}/contents/.claude/gates.json?ref=${MAIN}`] = { content: b64(gates) };
  w[`repos/${REPO}/contents/.kit/floor.json?ref=${MAIN}`] = { content: b64(FLOOR) };
  w[`repos/${REPO}/pulls/7/files`] = [file];
  return landRedenen(api(w), { repo: REPO, nummer: 7, head: HEAD, branch: 'feat/x', pakketten: PACKAGE });
}

describe('agent-samenvoegen/AC-18: what refuses and what lands, on landRedenen', () => {
  test.each([
    'AGENTS.md',
    'docs/framework.md',
    'docs/operations/agent-doorloop.md',
    'src/core/api/auth/x.ts',
    'db/init/x.sql',
    'db/migrations/1_x.sql',
    'package.json',
    'mise.toml',
    'compose.yaml',
    'scripts/x.mjs',
    'src/x.test.ts',
    'docs/template/adr/x.md',
  ])('%s gives only the path reason', (file) => {
    expect(land(modified(file))).toStrictEqual({ redenen: [pathReason(file)] });
  });

  test('a spec without a changed status line gives only the path reason', () => {
    const file = { filename: SPEC, status: 'modified', changes: 2, patch: PATCH_TEXT };
    expect(land(file)).toStrictEqual({ redenen: [pathReason(SPEC)] });
  });

  test('a spec with a changed status line gives path and status', () => {
    const file = { filename: SPEC, status: 'modified', changes: 2, patch: PATCH_STATUS };
    expect(land(file)).toStrictEqual({ redenen: [pathReason(SPEC), statusReden(SPEC)] });
  });

  test('in an app a changed spec status line gives only the status reason', () => {
    const spec = 'docs/specs/x.md';
    const file = { filename: spec, status: 'modified', changes: 2, patch: PATCH_STATUS };
    expect(land(file, APP_GATES)).toStrictEqual({ redenen: [statusReden(spec)] });
  });

  test('a floor file gives path and floor', () => {
    const file = 'scripts/kit/floor.mjs';
    expect(land(modified(file))).toStrictEqual({ redenen: [pathReason(file), floorReden(file)] });
  });

  test('a deleted test gives path and test', () => {
    const file = 'src/web/x.test.ts';
    expect(land({ filename: file, status: 'removed' })).toStrictEqual({ redenen: [pathReason(file), testReden(file)] });
  });

  test.each(['.claude/settings.json', '.github/x', 'rails/hooks/a.mjs', 'lefthook.yml'])(
    '%s gives path and settings',
    (file) => {
      expect(land(modified(file))).toStrictEqual({ redenen: [pathReason(file), settingsReden(file)] });
    },
  );

  test.each(['src/web/x.tsx', 'docs/plans/a.md'])('%s lands, without a notice', (file) => {
    expect(land(modified(file))).toStrictEqual({ redenen: [] });
  });
});
