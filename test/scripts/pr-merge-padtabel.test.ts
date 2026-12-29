import { describe, expect, test } from 'vitest';
import { judgeMerge } from '../../scripts/kit/pr-merge.mjs';
import { OLD, fresh } from '../rails/padtabel-kit';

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
const REQUIRED = ['gate:fast', 'check-core'];
const GATES = `repos/${REPO}/contents/.claude/gates.json?ref=${MAIN}`;
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64');

type World = Record<string, unknown>;

const check = (name: string, sha: string) => ({
  id: 1,
  name,
  head_sha: sha,
  status: 'completed',
  conclusion: 'success',
  app: { id: ACTIONS },
});

function world(gates: unknown): World {
  return {
    [`repos/${REPO}/branches/main`]: { commit: { sha: MAIN } },
    [GATES]: { content: b64(gates) },
    [`repos/${REPO}/contents/.claude/decisions.json?ref=${MAIN}`]: { content: b64({ requiredChecks: REQUIRED }) },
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
    [`repos/${REPO}/commits/${HEAD}/check-runs`]: { check_runs: REQUIRED.map((n) => check(n, HEAD)) },
    [`repos/${REPO}/commits/${MAIN}/check-runs?filter=all`]: { check_runs: [check('gate:fast', MAIN)] },
  };
}

function api(w: World) {
  return (endpoint: string) => {
    const key = endpoint.replace(/[?&]per_page=100&page=\d+$/, '');
    if (!(key in w)) throw new Error(`unknown endpoint ${key}`);
    const answer = w[key];
    if (answer instanceof Error) throw answer;
    return answer;
  };
}

const reasons = (w: World) => judgeMerge(api(w), { repo: REPO, number: 7, head: HEAD }).reasons;

const FORMS: [string, Record<string, unknown>][] = [
  ['(a) new form', fresh()],
  ['(b) old form of 30cc352', OLD.raw],
];

// CHANGED (agent-samenvoegen AC-3, ADR 0093; R-TEST-02): the script reads the path table again. In the new form (a) a
// valid PR still merges; in the old form (b) without `paden` the path table cannot be read and the script refuses.
describe('padtabel/AC-5 pr:merge reads the mode from main in both forms', () => {
  test('(a) new form: beoordeelMerge merges a valid PR (padtabel/AC-5)', () => {
    expect(reasons(world(fresh()))).toEqual([]);
  });

  test('(b) old form of 30cc352: the path table cannot be read, beoordeelMerge does not merge (padtabel/AC-5)', () => {
    expect(reasons(world(OLD.raw))).toEqual([
      'the files of the PR or the path table on main cannot be read: the owner lands it',
    ]);
  });

  test.each(FORMS)('%s: without mode non-critical beoordeelMerge does not merge (padtabel/AC-5)', (_n, raw) => {
    expect(reasons(world({ ...raw, merge: 'eigenaar' })).join('\n')).toMatch(/mode/);
  });
});
