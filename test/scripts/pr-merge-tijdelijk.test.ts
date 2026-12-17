import { describe, expect, test } from 'vitest';
import { beoordeelMerge, TIJDELIJK_TOT } from '../../scripts/kit/pr-merge.mjs';
import { nieuw } from '../rails/padtabel-kit';
import { expectAbsent } from '../support/absence';

// Temporary exception (owner decision of 2026-12-17, in chat): until TIJDELIJK_TOT the main session may land a PR with an
// owner path or a changed spec status line. Fake API like test/scripts/pr-merge-padtabel.test.ts.
const REPO = 'BramLambertJansen/template';
const HEAD = 'a'.repeat(40);
const MAIN = 'b'.repeat(40);
const ACTIONS = 15368;
const VEREIST = ['gate:fast', 'check-core'];
const b64 = (waarde: unknown) => Buffer.from(JSON.stringify(waarde)).toString('base64');
const VOOR = new Date('2026-12-31T23:59:59Z');
const NA = new Date(`${TIJDELIJK_TOT}T00:00:00Z`);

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

const beoordeel = (w: Wereld, nu?: Date, head = HEAD) =>
  beoordeelMerge(api(w), { repo: REPO, nummer: 7, head, ...(nu ? { nu } : {}) });
const OWNER_PAD = '.claude/settings.json';
const SPEC = 'docs/template/specs/x.md';
const PATCH_STATUS = '@@ -1,4 +1,4 @@\n ---\n-status: voorstel\n+status: goedgekeurd # #796\n namespace: x';
const PROTECTED = /protected path/;
const SPEC_REDEN = /status line of a spec/;
const GEEN_PAD = { recognizes: ['touches a protected path (x): the owner lands it'] } as const;

function metBestanden(bestanden: Record<string, unknown>[]): Wereld {
  const w = wereld(OWNER_PAD);
  w[`repos/${REPO}/pulls/7/files`] = bestanden;
  return w;
}

describe('temporary exception: main session lands owner-path PRs until TIJDELIJK_TOT', () => {
  test('before expiry an owner-path PR is allowed and a notice line is produced', () => {
    const { redenen, notities } = beoordeel(wereld(OWNER_PAD), VOOR);
    expect(redenen).toEqual([]);
    expect(notities).toEqual([expect.stringMatching(/TEMPORARY EXCEPTION until 2027-01-01.*protected path/)]);
  });

  test('before expiry a spec status line change is lifted, from expiry it is refused', () => {
    const w = metBestanden([{ filename: SPEC, status: 'modified', changes: 2, patch: PATCH_STATUS }]);
    const voor = beoordeel(w, VOOR);
    expect(voor.redenen).toEqual([]);
    // the spec path is also an owner path in the table, so both reasons are lifted
    expect(voor.notities).toEqual([expect.stringMatching(PROTECTED), expect.stringMatching(SPEC_REDEN)]);
    const na = beoordeel(w, NA);
    expect(na.redenen.join('\n')).toMatch(SPEC_REDEN);
    expect(na.notities).toBeUndefined();
  });

  test('a PR with both reasons gives two notice lines', () => {
    const w = metBestanden([
      { filename: OWNER_PAD, status: 'modified' },
      { filename: SPEC, status: 'modified', changes: 2, patch: PATCH_STATUS },
    ]);
    const { redenen, notities } = beoordeel(w, VOOR);
    expect(redenen).toEqual([]);
    expect(notities).toHaveLength(2);
    expect(notities?.[0]).toMatch(PROTECTED);
    expect(notities?.[1]).toMatch(SPEC_REDEN);
  });

  test('before expiry a PR without protected paths gives no notice', () => {
    expect(beoordeel(wereld('src/web/x.tsx'), VOOR)).toEqual({ redenen: [] });
  });

  test('from the expiry date the owner path is refused again', () => {
    const { redenen, notities } = beoordeel(wereld(OWNER_PAD), NA);
    expect(redenen.join('\n')).toMatch(/protected path/);
    expect(notities).toBeUndefined();
  });

  test('without a date the rules stay strict', () => {
    expect(beoordeel(wereld(OWNER_PAD)).redenen.join('\n')).toMatch(/protected path/);
  });
});

describe('temporary exception: all other refusals stay before expiry', () => {
  test('red required check on the head', () => {
    const w = wereld(OWNER_PAD);
    w[`repos/${REPO}/commits/${HEAD}/check-runs`] = {
      check_runs: [check('gate:fast', HEAD, 'failure'), check('check-core', HEAD)],
    };
    expect(beoordeel(w, VOOR).redenen.join('\n')).toMatch(/gate:fast/);
  });

  test('draft PR', () => {
    const w = wereld(OWNER_PAD);
    w[`repos/${REPO}/pulls/7`] = {
      state: 'open',
      draft: true,
      base: { ref: 'main' },
      head: { sha: HEAD, repo: { full_name: REPO } },
    };
    const tekst = beoordeel(w, VOOR).redenen.join('\n');
    expect(tekst).toMatch(/the PR is a draft/);
    expectAbsent(tekst, PROTECTED, GEEN_PAD);
  });

  test('stale head', () => {
    const w = wereld(OWNER_PAD);
    const ander = 'c'.repeat(40);
    w[`repos/${REPO}/commits/${ander}/check-runs`] = { check_runs: VEREIST.map((n) => check(n, ander)) };
    const tekst = beoordeel(w, VOOR, ander).redenen.join('\n');
    expect(tekst).toMatch(/is not the local HEAD/);
    expectAbsent(tekst, PROTECTED, GEEN_PAD);
  });

  test('fork', () => {
    const w = wereld(OWNER_PAD);
    w[`repos/${REPO}/pulls/7`] = {
      state: 'open',
      draft: false,
      base: { ref: 'main' },
      head: { sha: HEAD, repo: { full_name: 'someone/fork' } },
    };
    const tekst = beoordeel(w, VOOR).redenen.join('\n');
    expect(tekst).toMatch(/\(fork\)/);
    expectAbsent(tekst, PROTECTED, GEEN_PAD);
  });

  test('red main', () => {
    const w = wereld(OWNER_PAD);
    w[`repos/${REPO}/commits/${MAIN}/check-runs?filter=all`] = { check_runs: [check('gate:fast', MAIN, 'failure')] };
    expect(beoordeel(w, VOOR).redenen.join('\n')).toMatch(/main is not green/);
  });

  test('mode on main is not niet-kritiek', () => {
    const w = wereld(OWNER_PAD);
    w[`repos/${REPO}/contents/.claude/gates.json?ref=${MAIN}`] = { content: b64({ ...nieuw(), merge: 'eigenaar' }) };
    expect(beoordeel(w, VOOR).redenen.join('\n')).toMatch(/mode/);
  });

  test('an unreadable file list still refuses', () => {
    const w = wereld(OWNER_PAD);
    w[`repos/${REPO}/pulls/7/files`] = new Error('boom');
    expect(beoordeel(w, VOOR).redenen.join('\n')).toMatch(/cannot be read/);
  });
});
