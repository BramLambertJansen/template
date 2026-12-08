import { describe, expect, test } from 'vitest';
import { beoordeelMerge } from '../../scripts/kit/pr-merge.mjs';
import { OUD, nieuw } from '../rails/padtabel-kit';

// padtabel/AC-5: `pr:merge` reads the `gates.json` of main in the new form (a) and the old form of 30cc352 (b).
// Fake API like test/scripts/pr-merge.test.ts.
// CHANGED (templateregime AC-7, ADR 0089 punt 5): `pr:merge` now reads only the mode `merge`, no longer the block
// agentMerge or the path table. Removed: the cases about `leesAgentMerge`, `agentMergeFouten`, maxRegels, maxBytes and
// the path verdict of the diff guard, and "(c) paden naast gates faalt dicht" (that was the reader of the content
// check; the consistency of gates.json is checked by check-docs in CI). The world no longer has a file list, compare,
// job agent-merge or review.
const REPO = 'BramLambertJansen/template';
const HEAD = 'a'.repeat(40);
const MAIN = 'b'.repeat(40);
const ACTIONS = 15368;
const VEREIST = ['gate:fast', 'check-core'];
const GATES = `repos/${REPO}/contents/.claude/gates.json?ref=${MAIN}`;
const b64 = (waarde: unknown) => Buffer.from(JSON.stringify(waarde)).toString('base64');

type Wereld = Record<string, unknown>;

const check = (name: string, sha: string) => ({
  id: 1,
  name,
  head_sha: sha,
  status: 'completed',
  conclusion: 'success',
  app: { id: ACTIONS },
});

function wereld(gates: unknown): Wereld {
  return {
    [`repos/${REPO}/branches/main`]: { commit: { sha: MAIN } },
    [GATES]: { content: b64(gates) },
    [`repos/${REPO}/contents/.claude/decisions.json?ref=${MAIN}`]: { content: b64({ requiredChecks: VEREIST }) },
    [`repos/${REPO}/pulls/7`]: {
      state: 'open',
      draft: false,
      base: { ref: 'main' },
      head: { sha: HEAD, repo: { full_name: REPO } },
    },
    // CHANGED (agent-samenvoegen AC-3 en AC-4, ADR 0093): the script reads the files of the PR and the path table
    // again; an app file that does not exist (404) counts as empty. The endpoints of the boundary check (templateregime
    // AC-14) are gone.
    [`repos/${REPO}/contents/.claude/gates.app.json?ref=${MAIN}`]: new Error('gh: Not Found (HTTP 404)'),
    [`repos/${REPO}/pulls/7/files`]: [{ filename: 'src/web/x.tsx', status: 'modified' }],
    [`repos/${REPO}/commits/${HEAD}/check-runs`]: { check_runs: VEREIST.map((n) => check(n, HEAD)) },
    [`repos/${REPO}/commits/${MAIN}/check-runs?filter=all`]: { check_runs: [check('gate:fast', MAIN)] },
  };
}

function api(w: Wereld) {
  return (endpoint: string) => {
    const sleutel = endpoint.replace(/[?&]per_page=100&page=\d+$/, '');
    if (!(sleutel in w)) throw new Error(`onbekend endpoint ${sleutel}`);
    const antwoord = w[sleutel];
    if (antwoord instanceof Error) throw antwoord;
    return antwoord;
  };
}

const redenen = (w: Wereld) => beoordeelMerge(api(w), { repo: REPO, nummer: 7, head: HEAD }).redenen;

const VORMEN: [string, Record<string, unknown>][] = [
  ['(a) nieuwe vorm', nieuw()],
  ['(b) oude vorm van 30cc352', OUD.ruw],
];

// CHANGED (agent-samenvoegen AC-3, ADR 0093; R-TEST-02): the script reads the path table again. In the new form (a) a
// valid PR still merges; in the old form (b) without `paden` the path table cannot be read and the script refuses.
describe('padtabel/AC-5 pr:merge leest de modus uit main in beide vormen', () => {
  test('(a) nieuwe vorm: beoordeelMerge merget een geldige PR (padtabel/AC-5)', () => {
    expect(redenen(wereld(nieuw()))).toEqual([]);
  });

  test('(b) oude vorm van 30cc352: de padtabel is niet te lezen, beoordeelMerge merget niet (padtabel/AC-5)', () => {
    expect(redenen(wereld(OUD.ruw))).toEqual([
      'de bestanden van de PR of de padtabel op main zijn niet te lezen: de eigenaar voegt samen',
    ]);
  });

  test.each(VORMEN)('%s: zonder modus niet-kritiek merget beoordeelMerge niet (padtabel/AC-5)', (_n, ruw) => {
    expect(redenen(wereld({ ...ruw, merge: 'eigenaar' })).join('\n')).toMatch(/modus/);
  });
});
