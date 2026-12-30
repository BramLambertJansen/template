import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { numberFrom, conditions } from '../../scripts/kit/pr-merge.mjs';

// `pnpm pr:merge` (ADR 0069 point 3, agent-samenvoegen/AC-8): per condition a simulated REST answer that
// stops the merge. The world `goed` is mergeable; every test changes exactly one answer.
// CHANGED (templateregime AC-7, ADR 0089 punt 5): the content check is gone. The rows about the job agent-merge (6),
// "achter main" and "review op een oude SHA", and the test about a run without pull_requests were removed; the world
// no longer has an agentMerge block, file list, compare, job agent-merge, workflow runs or review comments.
const REPO = 'BramLambertJansen/template';
const HEAD = 'a'.repeat(40);
const MAIN = 'b'.repeat(40);
const ACTIONS = 15368;
const REQUIRED = ['gate:fast', 'check-core'];
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64');

type World = Record<string, unknown>;

function check(name: string, sha: string, extra: Record<string, unknown> = {}) {
  return { id: 1, name, head_sha: sha, status: 'completed', conclusion: 'success', app: { id: ACTIONS }, ...extra };
}

const PR = { state: 'open', draft: false, base: { ref: 'main' }, head: { sha: HEAD, repo: { full_name: REPO } } };

function good(): World {
  return {
    [`repos/${REPO}/branches/main`]: { commit: { sha: MAIN } },
    [`repos/${REPO}/contents/.claude/gates.json?ref=${MAIN}`]: {
      content: b64({
        merge: 'niet-kritiek',
        maintenance: { repository: REPO },
        paden: { 'src/**': { besluit: 'agent' } },
      }),
    },
    // CHANGED (agent-samenvoegen AC-3, ADR 0093): the script reads the path table and the files of the PR again; an
    // app file that does not exist (404) counts as empty.
    [`repos/${REPO}/contents/.claude/gates.app.json?ref=${MAIN}`]: new Error('gh: Not Found (HTTP 404)'),
    [`repos/${REPO}/contents/.claude/decisions.json?ref=${MAIN}`]: { content: b64({ requiredChecks: REQUIRED }) },
    [`repos/${REPO}/pulls/7`]: {
      state: 'open',
      draft: false,
      base: { ref: 'main' },
      head: { sha: HEAD, repo: { full_name: REPO } },
      additions: 10,
      deletions: 2,
    },
    [`repos/${REPO}/pulls/7/files`]: [{ filename: 'src/web/x.tsx', status: 'modified' }],
    [`repos/${REPO}/commits/${HEAD}/check-runs`]: { check_runs: REQUIRED.map((n) => check(n, HEAD)) },
    [`repos/${REPO}/commits/${MAIN}/check-runs?filter=all`]: { check_runs: [check('gate:fast', MAIN)] },
    // CHANGED (agent-samenvoegen AC-4, ADR 0093): the endpoints of the boundary check (templateregime AC-14) are gone.
  };
}

function api(world: World) {
  return (endpoint: string) => {
    const key = endpoint.replace(/[?&]per_page=100&page=\d+$/, '');
    if (!(key in world)) throw new Error(`unknown endpoint ${key}`);
    const answer = world[key];
    if (answer instanceof Error) throw answer;
    return answer;
  };
}

function reasons(adjustment: (w: World) => void = () => {}) {
  const world = good();
  adjustment(world);
  return conditions(api(world), { repo: REPO, number: 7, head: HEAD }).join('\n');
}

const put = (key: string, value: unknown) => (w: World) => {
  w[`repos/${REPO}/${key}`] = value;
};

describe('agent-samenvoegen/AC-8 pr:merge', () => {
  // Moved from schrap-documentbewaking-templateregime.test.ts (ADR 0100 point 4): a push between the check and the merge
  // must not be merged unchecked.
  test('the merge call carries the checked head as condition of the squash merge', () => {
    const script = readFileSync(path.join(import.meta.dirname, '../../scripts/kit/pr-merge.mjs'), 'utf8');
    const call = /execFileSync\(\s*'gh',\s*\[([^\]]*)\]/g;
    const merges = [...script.matchAll(call)].map((m) => m[1] ?? '').filter((args) => args.includes("'PUT'"));
    expect(merges).toHaveLength(1);
    expect(merges[0]).toContain('/pulls/${String(number)}/merge`');
    expect(merges[0]).toContain("'merge_method=squash'");
    expect(merges[0]).toMatch(/'-f',\s*`sha=\$\{head\}`/);
  });

  test('all conditions fulfilled: no reason', () => {
    expect(reasons()).toBe('');
  });

  test.each([
    ['mode owner', put(`contents/.claude/gates.json?ref=${MAIN}`, { content: b64({ merge: 'eigenaar' }) }), /mode/],
    ['mode missing', put(`contents/.claude/gates.json?ref=${MAIN}`, { content: b64({}) }), /mode/],
    ['gates.json unreadable', put(`contents/.claude/gates.json?ref=${MAIN}`, { content: 'broken' }), /mode/],
    ['PR closed', put('pulls/7', { ...PR, state: 'closed' }), /not open/],
    ['draft', put('pulls/7', { ...PR, draft: true }), /draft/],
    ['base not main', put('pulls/7', { ...PR, base: { ref: 'dev' } }), /base/],
    [
      'fork',
      put('pulls/7', {
        ...PR,
        head: { sha: HEAD, repo: { full_name: 'x/y' } },
      }),
      /fork/,
    ],
    [
      'other head',
      put('pulls/7', {
        ...PR,
        head: { sha: 'c'.repeat(40), repo: { full_name: REPO } },
      }),
      /local HEAD/,
    ],
    [
      'required check red',
      put(`commits/${HEAD}/check-runs`, {
        check_runs: [check('gate:fast', HEAD, { conclusion: 'failure' }), check('check-core', HEAD)],
      }),
      /required checks not green/,
    ],
    [
      'required check missing on the head',
      put(`commits/${HEAD}/check-runs`, { check_runs: [check('gate:fast', HEAD)] }),
      /required checks not green/,
    ],
    [
      'required check from another app',
      put(`commits/${HEAD}/check-runs`, {
        check_runs: [check('gate:fast', HEAD), check('check-core', HEAD, { app: { id: 1 } })],
      }),
      /required checks not green/,
    ],
    [
      'main red',
      put(`commits/${MAIN}/check-runs?filter=all`, {
        check_runs: [check('gate:fast', MAIN, { conclusion: 'failure' })],
      }),
      /main is not green/,
    ],
    [
      'main still running',
      put(`commits/${MAIN}/check-runs?filter=all`, {
        check_runs: [check('gate:fast', MAIN, { status: 'in_progress', conclusion: null })],
      }),
      /main is not green/,
    ],
    [
      'main without checks',
      put(`commits/${MAIN}/check-runs?filter=all`, { check_runs: [] }),
      /no required check on the tip of main/,
    ],
  ])('%s', (_name, adjustment, reason) => {
    expect(reasons(adjustment)).toMatch(reason);
  });

  test.each([[[]], [['0']], [['7', '8']], [['7;x']], [['abc']]])('invalid argument %j', (args) => {
    expect(() => numberFrom(args)).toThrow(/Usage: pnpm pr:merge <nummer>/);
  });
});

// CHANGED (ADR 0078 punt 1 en 2, herzien in #696; ADR 0089 punt 5): pr:merge no longer reads the section Leerpunt;
// with `geen test:` the owner merges by convention.
describe('leerlus-bewijs/AC-4 pr:merge does not read the Lesson section', () => {
  const PULL = good()[`repos/${REPO}/pulls/7`];
  const withBody = (body: string) => put('pulls/7', { ...Object(PULL), body });

  test('leerlus-bewijs/AC-4: evidence with a test path: no reason', () => {
    expect(reasons(withBody('## Lesson\n\n- #9: step Check; evidence test/scripts/x.test.ts'))).toBe('');
  });

  test('leerlus-bewijs/AC-4: no test: in the description no longer gives a reason', () => {
    expect(reasons(withBody('## Lesson\n\n- #9: step Skill; evidence no test: only skill text'))).toBe('');
  });
});
