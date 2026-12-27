import { describe, expect, test } from 'vitest';
import { STEEKPROEF, beoordeelMerge, slotRegels } from '../../scripts/kit/pr-merge.mjs';

// `pnpm pr:merge` without a size limit (removed, ADR 0089 point 5) and without an external review condition with a
// sample rule after the merge (agent-samenvoegen/AC-10): simulated REST answers. The world `goed` is mergeable and on
// purpose knows no endpoint at all for comments, check suites, reviews or branch PRs: an unknown endpoint throws.
const BOT = 'chatgpt-codex-connector[bot]';
const MARKER = '<!-- codex-review-state:v1';
const REPO = 'BramLambertJansen/template';
const HEAD = 'a'.repeat(40);
const MAIN = 'b'.repeat(40);
const ACTIONS = 15368;
const VEREIST = ['gate:fast', 'check-core'];
const REVIEW = { user: { login: 'BramLambertJansen' }, body: `Review ${HEAD}: no blocking findings` };
const b64 = (waarde: unknown) => Buffer.from(JSON.stringify(waarde)).toString('base64');

type Wereld = Record<string, unknown>;

function check(name: string, sha: string) {
  return { id: 1, name, head_sha: sha, status: 'completed', conclusion: 'success', app: { id: ACTIONS } };
}

const PULL = {
  state: 'open',
  draft: false,
  base: { ref: 'main' },
  head: { sha: HEAD, ref: 'claude/x', repo: { full_name: REPO } },
  additions: 9000,
  deletions: 9000,
  changed_files: 900,
};

function goed(): Wereld {
  return {
    [`repos/${REPO}/branches/main`]: { commit: { sha: MAIN } },
    [`repos/${REPO}/contents/.claude/gates.json?ref=${MAIN}`]: {
      content: b64({
        merge: 'niet-kritiek',
        onderhoud: { repository: REPO },
        paden: { 'src/**': { besluit: 'agent' } },
      }),
    },
    // CHANGED (agent-samenvoegen AC-3 en AC-4, ADR 0093): the script reads the path table and the files of the PR
    // again; an app file that does not exist (404) counts as empty. The endpoints of the boundary check (templateregime
    // AC-14) are gone.
    [`repos/${REPO}/contents/.claude/gates.app.json?ref=${MAIN}`]: new Error('gh: Not Found (HTTP 404)'),
    [`repos/${REPO}/contents/.claude/decisions.json?ref=${MAIN}`]: { content: b64({ requiredChecks: VEREIST }) },
    [`repos/${REPO}/pulls/7`]: PULL,
    [`repos/${REPO}/pulls/7/files`]: [{ filename: 'src/web/x.tsx', status: 'modified' }],
    [`repos/${REPO}/commits/${HEAD}/check-runs`]: { check_runs: VEREIST.map((n) => check(n, HEAD)) },
    [`repos/${REPO}/commits/${MAIN}/check-runs?filter=all`]: { check_runs: [check('gate:fast', MAIN)] },
  };
}

function api(wereld: Wereld, gelezen: string[] = []) {
  return (endpoint: string) => {
    const sleutel = endpoint.replace(/[?&]per_page=100&page=\d+$/, '');
    gelezen.push(sleutel);
    if (!(sleutel in wereld)) throw new Error(`unknown endpoint ${sleutel}`);
    const antwoord = wereld[sleutel];
    if (antwoord instanceof Error) throw antwoord;
    return antwoord;
  };
}

function uitslag(aanpassing: (w: Wereld) => void = () => {}) {
  const wereld = goed();
  aanpassing(wereld);
  return beoordeelMerge(api(wereld), { repo: REPO, nummer: 7, head: HEAD });
}

const redenen = (aanpassing?: (w: Wereld) => void) => uitslag(aanpassing).redenen.join('\n');

const zet =
  (...paren: [string, unknown][]) =>
  (w: Wereld) => {
    for (const [sleutel, waarde] of paren) w[`repos/${REPO}/${sleutel}`] = waarde;
  };

// CHANGED (templateregime AC-7, ADR 0089 punt 5): the describe "AC-9 pr:merge telt de omvang via REST" (9 tests) was
// removed with the size limit; the world no longer has an agentMerge block, file list, compare or job agent-merge.
// New: the assessment no longer reads the file list and the workflow runs.
describe('templateregime/AC-7 pr:merge does no content check', () => {
  // CHANGED (ADR 0100 point 4): `PULL` now has a size, taken over from the deleted case in
  // schrap-documentbewaking-templateregime.test.ts; without it a size limit would compare NaN and stay unseen.
  test('a PR of 18,000 lines in 900 files: no reason', () => {
    expect(redenen()).toBe('');
  });

  // CHANGED (agent-samenvoegen AC-3, ADR 0093; R-TEST-02): `pulls/7/files` is out of the regex and out of the title:
  // the path check reads the file list again (the script still does not count the size).
  test('the assessment reads no compare, workflow runs or comments', () => {
    const gelezen: string[] = [];
    beoordeelMerge(api(goed(), gelezen), { repo: REPO, nummer: 7, head: HEAD });
    expect(gelezen.filter((e) => /compare\/|actions\/runs|issues\/7\/comments/.test(e))).toEqual([]);
  });
});

describe('agent-samenvoegen/AC-10 no external review condition, sample line after the merge', () => {
  const EERSTE = `PR #7 merged at ${HEAD}. Report PR and SHA in the thread and follow the CI on main (ADR 0069 point 5).`;
  const samenvatting = (stand: Record<string, unknown>) => ({
    user: { login: BOT },
    body: `${MARKER} ${JSON.stringify({ code_review: stand }).replaceAll('{', '&#123;').replaceAll('}', '&#125;')} -->`,
  });
  const OOG = { user: { login: BOT }, content: 'eyes', created_at: '2026-11-03T10:01:00Z' };
  const LOPEND = samenvatting({ status: 'running', commit_sha: HEAD });

  test('a world without any trace of the bot: no reason and no state', () => {
    expect(uitslag()).toEqual({ redenen: [] });
  });

  test('a 👀 from the bot on the PR and a summary running give no reason', () => {
    const u = uitslag(zet(['issues/7/comments', [REVIEW, LOPEND]], ['issues/7/reactions', [OOG]]));
    expect(u).toEqual({ redenen: [] });
  });

  test('the assessment reads no reactions, check suites, reviews, inline comments or branch PRs', () => {
    const gelezen: string[] = [];
    beoordeelMerge(api(goed(), gelezen), { repo: REPO, nummer: 7, head: HEAD });
    expect(gelezen.filter((e) => /reactions|check-suites|\/reviews|pulls\/7\/comments|pulls\?head=/.test(e))).toEqual(
      [],
    );
  });

  test('a summary from the bot with open findings on the head does not block the merge', () => {
    const open = samenvatting({ status: 'completed', commit_sha: HEAD, has_unresolved_findings: true });
    expect(uitslag(zet(['issues/7/comments', [REVIEW, open]])).redenen).toEqual([]);
  });

  test('slotRegels gives exactly two lines: the closing line and the sample line', () => {
    expect(slotRegels(7, HEAD)).toEqual([EERSTE, STEEKPROEF]);
  });

  test('the sample line is literally the one from the spec', () => {
    expect(STEEKPROEF).toBe('Report this merge as a sample (ADR 0069 point 5).');
  });

  test('the sample line also comes for a world without any trace of the bot', () => {
    expect(uitslag().redenen).toEqual([]);
    expect(slotRegels(7, HEAD).at(-1)).toBe(STEEKPROEF);
  });
});
