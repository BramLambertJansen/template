import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { combined } from '../../rails/hooks/lib/path-table.mjs';
import * as prMerge from '../../scripts/kit/pr-merge.mjs';

// spec agent-samenvoegen (docs/template/specs/agent-samenvoegen.md, ADR 0093), tests before the build: the merge
// script decides on the path table again. AC-1 and AC-2 test the pure function `protectedPath(pad, tabel, repo)`
// (`table` = the combined raw gates content, `repo` = `owner/naam`; gives `true` or `false`); AC-3 and AC-4 test
// `judgeMerge` with a fake API per endpoint, like test/scripts/pr-merge.test.ts. AC-5 is in
// test/scripts/github-ruleset-template-regime.test.ts. AC-7 is withdrawn (process evidence, ADR 0100).
//
// Conventions the build follows (they follow from the spec, but the spec names no exact form):
// - a 404 from GitHub is, in the fake API, an Error with "HTTP 404" in the message (that is how `gh api` reports it);
//   any other error on `gates.app.json` means it cannot be read, so a reason;
// - `protectedPath` throws on a path table that cannot be read (old form without `paths`); `judgeMerge` catches
//   that.
const ROOT = path.join(import.meta.dirname, '../..');
const REPO = 'BramLambertJansen/template';
const APP = 'owner/app';
const HEAD = 'a'.repeat(40);
const MAIN = 'b'.repeat(40);
const ACTIONS = 15368;
const REQUIRED = ['gate:fast', 'check-core'];
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64');
const NOT_FOUND = new Error('gh: Not Found (HTTP 404)');

function asObject(raw: unknown): Record<string, unknown> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('expected an object');
  return Object.fromEntries(Object.entries(raw));
}

const REAL: unknown = JSON.parse(readFileSync(path.join(ROOT, '.claude/gates.json'), 'utf8'));
// The path table of the template: the real gates.json with `maintenance.repository` equal to REPO. Set explicitly,
// because an app has no `maintenance`: there the file lacks it.
const TEMPLATE_TABLE = { ...asObject(REAL), merge: 'non-critical', maintenance: { repository: REPO } };
// The same table without `maintenance`: this is what the path table of an app looks like.
const APP_TABLE = Object.fromEntries(Object.entries(TEMPLATE_TABLE).filter(([key]) => key !== 'maintenance'));

function protectedPath(path: string, table: unknown, repo: string): unknown {
  const fn: unknown = Reflect.get(prMerge, 'protectedPath');
  expect(typeof fn, 'protectedPath is an export of scripts/kit/pr-merge.mjs').toBe('function');
  return typeof fn === 'function' ? Reflect.apply(fn, undefined, [path, table, repo]) : undefined;
}

// The paths that do not get exactly `false` (so also on a missing or wrong outcome): an empty list is correct.
function notFree(paths: string[], table: unknown, repo: string): string[] {
  return paths.filter((path) => protectedPath(path, table, repo) !== false);
}

describe('agent-samenvoegen/AC-1 padtoets, template', () => {
  test('agent-samenvoegen/AC-1: src/web/x.tsx and docs/x.md are free (decision agent)', () => {
    expect(notFree(['src/web/x.tsx', 'docs/x.md'], TEMPLATE_TABLE, REPO)).toEqual([]);
  });

  // CHANGED (roadmap-removed, ADR 0134): the cases that need a protected .md file use docs/new-app.md (level gate);
  // without its row docs/roadmap.md falls under docs/**, which an agent may land.
  test.each(['docs/new-app.md', 'src/x.test.ts', 'scripts/x.mjs', 'package.json', 'LICENSE'])(
    'agent-samenvoegen/AC-1: %s is protected (decision not agent, or no matching glob)',
    (path) => {
      expect(protectedPath(path, TEMPLATE_TABLE, REPO)).toBe(true);
    },
  );
});

describe('agent-samenvoegen/AC-2 padtoets, app', () => {
  const FREE = [
    'src/x.test.ts',
    'test/x.test.ts',
    'docs/new-app.md',
    'docs/specs/x.md',
    'src/api/app.ts',
    'deploy/x/y.ts',
    'src/web/x.tsx',
  ];
  const PROTECTED = [
    '.github/workflows/x.yml',
    'package.json',
    'scripts/x.mjs',
    'AGENTS.md',
    'eslint.config.js',
    '.claude/agents/x.md',
    'docs/adr/0001-x.md',
    'db/migrations/1_x.sql',
    'src/core/api/auth/x.ts',
    'src/core/web/x.tsx',
    'docs/template/adr/x.md',
  ];

  test('agent-samenvoegen/AC-2: the free paths are free in a path table without maintenance', () => {
    expect(notFree(FREE, APP_TABLE, REPO)).toEqual([]);
  });

  test.each(PROTECTED)('agent-samenvoegen/AC-2: %s is protected in a path table without maintenance', (path) => {
    expect(protectedPath(path, APP_TABLE, REPO)).toBe(true);
  });

  test('agent-samenvoegen/AC-2: also with maintenance of another repository the narrow list of an app counts', () => {
    expect(protectedPath('src/x.test.ts', TEMPLATE_TABLE, APP)).toBe(false);
    expect(protectedPath('docs/new-app.md', TEMPLATE_TABLE, APP)).toBe(false);
    expect(protectedPath('scripts/x.mjs', TEMPLATE_TABLE, APP)).toBe(true);
    expect(protectedPath('src/core/web/x.tsx', TEMPLATE_TABLE, APP)).toBe(true);
  });

  test('agent-samenvoegen/AC-2: the same path table with maintenance equal to the repository is the broad list of the template', () => {
    expect(protectedPath('src/x.test.ts', TEMPLATE_TABLE, REPO)).toBe(true);
    expect(protectedPath('src/x.test.ts', TEMPLATE_TABLE, APP)).toBe(false);
  });

  describe('rows from .claude/gates.app.json, strictest wins', () => {
    const WITH_APP_ROWS = combined(APP_TABLE, {
      paths: {
        'src/billing/**': { decision: 'decision-pr' },
        'src/web/instellingen/**': { write: 'beforeReview' },
        'src/web/owner/**': { decision: 'owner' },
        'src/web/gate/**': { write: 'gate' },
      },
    });

    test.each(['src/billing/x.ts', 'src/web/instellingen/x.tsx'])(
      'agent-samenvoegen/AC-2: %s is made protected by a row with decision-pr or write beforeReview',
      (path) => {
        expect(protectedPath(path, WITH_APP_ROWS, REPO)).toBe(true);
      },
    );

    test('agent-samenvoegen/AC-2: a row with only owner or gate does not make a path protected', () => {
      const paths = ['src/web/owner/x.tsx', 'src/web/gate/x.tsx', 'src/web/x.tsx'];
      expect(notFree(paths, WITH_APP_ROWS, REPO)).toEqual([]);
    });
  });
});

// The fake API per endpoint, like test/scripts/pr-merge.test.ts. A value that is an Error is thrown; `Pages`
// delivers a list per page of 100.
class Pages {
  readonly items: unknown[];

  constructor(items: unknown[]) {
    this.items = items;
  }
}

type World = Record<string, unknown>;

function check(name: string, sha: string, extra: Record<string, unknown> = {}) {
  return { id: 1, name, head_sha: sha, status: 'completed', conclusion: 'success', app: { id: ACTIONS }, ...extra };
}

const files = (...paths: string[]) => paths.map((filename) => ({ filename, status: 'modified' }));

function good(repo: string, gates: unknown): World {
  const key = (rest: string) => `repos/${repo}/${rest}`;
  return {
    [key('branches/main')]: { commit: { sha: MAIN } },
    [key(`contents/.claude/gates.json?ref=${MAIN}`)]: { content: b64(gates) },
    [key(`contents/.claude/gates.app.json?ref=${MAIN}`)]: NOT_FOUND,
    [key(`contents/.claude/decisions.json?ref=${MAIN}`)]: { content: b64({ requiredChecks: REQUIRED }) },
    [key('pulls/7')]: {
      state: 'open',
      draft: false,
      base: { ref: 'main' },
      head: { sha: HEAD, repo: { full_name: repo } },
    },
    [key('pulls/7/files')]: files('src/web/x.tsx'),
    [key(`commits/${HEAD}/check-runs`)]: { check_runs: REQUIRED.map((name) => check(name, HEAD)) },
    [key(`commits/${MAIN}/check-runs?filter=all`)]: { check_runs: [check('gate:fast', MAIN)] },
  };
}

const templateWorld = () => good(REPO, TEMPLATE_TABLE);
const appWorld = () => good(APP, APP_TABLE);

const put = (repo: string, rest: string, value: unknown) => (w: World) => {
  w[`repos/${repo}/${rest}`] = value;
};
const putFiles = (repo: string, list: unknown) => put(repo, 'pulls/7/files', list);
const putApp = (repo: string, value: unknown) => put(repo, `contents/.claude/gates.app.json?ref=${MAIN}`, value);

function api(world: World, parsed: string[] = []) {
  return (endpoint: string) => {
    const key = endpoint.replace(/[?&]per_page=100&page=\d+$/, '');
    const page = Number(/[?&]page=(\d+)$/.exec(endpoint)?.[1] ?? '1');
    parsed.push(key);
    if (!(key in world)) throw new Error(`unknown endpoint ${key}`);
    const value = world[key];
    if (value instanceof Error) throw value;
    return value instanceof Pages ? value.items.slice((page - 1) * 100, page * 100) : value;
  };
}

function judge(world: World, repo = REPO, parsed: string[] = []): string[] {
  return prMerge.judgeMerge(api(world, parsed), { repo, number: 7, head: HEAD }).reasons;
}

function judgeWith(make: () => World, repo: string, ...adjustments: ((w: World) => void)[]): string[] {
  const world = make();
  for (const adjustment of adjustments) adjustment(world);
  return judge(world, repo);
}

const template = (...adjustments: ((w: World) => void)[]) => judgeWith(templateWorld, REPO, ...adjustments);
const app = (...adjustments: ((w: World) => void)[]) => judgeWith(appWorld, APP, ...adjustments);

const UNREADABLE = 'the files of the PR or the path table on main cannot be read: the owner lands it';
const isProtected = (paths: string) => `touches a protected path (${paths}): the owner lands it`;

describe('agent-samenvoegen/AC-3 the path check on the files of the PR', () => {
  test('agent-samenvoegen/AC-3: a PR with only free files gives no reason', () => {
    expect(template()).toEqual([]);
  });

  test('agent-samenvoegen/AC-3: the files come from repos/<repo>/pulls/<nr>/files, the path table from the head of main', () => {
    const parsed: string[] = [];
    judge(templateWorld(), REPO, parsed);
    expect(parsed).toContain(`repos/${REPO}/pulls/7/files`);
    expect(parsed).toContain(`repos/${REPO}/contents/.claude/gates.json?ref=${MAIN}`);
  });

  test('agent-samenvoegen/AC-3: a protected path gives exactly the reason with that path', () => {
    expect(template(putFiles(REPO, files('src/web/x.tsx', 'docs/new-app.md', 'docs/x.md')))).toEqual([
      isProtected('docs/new-app.md'),
    ]);
  });

  test('agent-samenvoegen/AC-3: renaming a protected path to a free path is protected (previous_filename)', () => {
    const renamed = [{ filename: 'docs/x.md', previous_filename: 'docs/new-app.md', status: 'renamed' }];
    const reasons = template(putFiles(REPO, renamed));
    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toMatch(/^touches a protected path \(.*docs\/new-app\.md.*\): the owner lands it$/);
  });

  test('agent-samenvoegen/AC-3: renaming a free path to a protected path is protected (filename)', () => {
    const renamed = [{ filename: 'scripts/x.mjs', previous_filename: 'docs/x.md', status: 'renamed' }];
    expect(template(putFiles(REPO, renamed))).toEqual([isProtected('scripts/x.mjs')]);
  });

  test('agent-samenvoegen/AC-3: renaming a free path to a free path gives no reason', () => {
    const renamed = [{ filename: 'docs/y.md', previous_filename: 'docs/x.md', status: 'renamed' }];
    expect(template(putFiles(REPO, renamed))).toEqual([]);
  });

  test('agent-samenvoegen/AC-3: at most five paths: with exactly five all five are listed, without "and <n> more"', () => {
    const five = ['docs/new-app.md', 'package.json', 'scripts/a.mjs', 'scripts/b.mjs', 'scripts/c.mjs'];
    expect(template(putFiles(REPO, files(...five)))).toEqual([isProtected(five.join(', '))]);
  });

  test('agent-samenvoegen/AC-3: with seven protected paths the first five are listed, then ", and 2 more"', () => {
    const seven = [
      'docs/new-app.md',
      'package.json',
      'scripts/a.mjs',
      'scripts/b.mjs',
      'scripts/c.mjs',
      'scripts/d.mjs',
      'scripts/e.mjs',
    ];
    expect(template(putFiles(REPO, files(...seven)))).toEqual([
      isProtected('docs/new-app.md, package.json, scripts/a.mjs, scripts/b.mjs, scripts/c.mjs, and 2 more'),
    ]);
  });

  test('agent-samenvoegen/AC-3: free files are not in the list and do not count toward "more"', () => {
    const six = ['docs/new-app.md', 'package.json', 'scripts/a.mjs', 'scripts/b.mjs', 'scripts/c.mjs', 'scripts/d.mjs'];
    const mixed = files('src/web/x.tsx', ...six.slice(0, 3), 'docs/x.md', ...six.slice(3), 'src/web/y.tsx');
    expect(template(putFiles(REPO, mixed))).toEqual([
      isProtected('docs/new-app.md, package.json, scripts/a.mjs, scripts/b.mjs, scripts/c.mjs, and 1 more'),
    ]);
  });

  test('agent-samenvoegen/AC-3: all pages are read: a protected path on the second page counts', () => {
    const free = Array.from({ length: 119 }, (_, i) => `src/web/free${String(i)}.tsx`);
    const list = new Pages(files(...free, 'package.json', 'src/web/laatste.tsx'));
    expect(template(putFiles(REPO, list))).toEqual([isProtected('package.json')]);
  });

  test('agent-samenvoegen/AC-3: the path check reads the files in an app the same way', () => {
    expect(app(putFiles(APP, files('src/web/x.tsx', 'src/core/api/auth/x.ts')))).toEqual([
      isProtected('src/core/api/auth/x.ts'),
    ]);
    expect(app(putFiles(APP, files('src/x.test.ts', 'docs/new-app.md', 'src/web/x.tsx')))).toEqual([]);
  });
});

describe('agent-samenvoegen/AC-3 unreadable: the owner lands it', () => {
  const UNREADABLE_LISTS: [string, unknown][] = [
    ['the list is not a list', 'broken'],
    ['the call for the list fails', new Error('gh: HTTP 502')],
    ['a file without filename', [{ status: 'modified' }]],
    ['a file without filename next to a free file', [...files('src/web/x.tsx'), { previous_filename: 'docs/x.md' }]],
    ['a filename that is not text', [{ filename: 7 }]],
    ['an item that is not an object', ['src/web/x.tsx']],
  ];

  test.each(UNREADABLE_LISTS)('agent-samenvoegen/AC-3: %s', (_name, list) => {
    expect(template(putFiles(REPO, list))).toEqual([UNREADABLE]);
  });

  test('agent-samenvoegen/AC-3: more than ten pages (1001 files) cannot be read', () => {
    const many = new Pages(files(...Array.from({ length: 1001 }, (_, i) => `src/web/free${String(i)}.tsx`)));
    expect(template(putFiles(REPO, many))).toEqual([UNREADABLE]);
  });

  const NO_MODE = 'the mode on main is not "non-critical": the owner lands it';
  const UNREADABLE_TABLES: [string, unknown, string][] = [
    // The closed list of keys refuses the old form as a whole, so no mode is read either.
    ['a path table in the old form, without paths', { merge: 'non-critical', gates: ['src/**'] }, NO_MODE],
    ['a path table whose paths key is not an object', { merge: 'non-critical', paths: 'src/**' }, UNREADABLE],
  ];

  test.each(UNREADABLE_TABLES)('agent-samenvoegen/AC-3: %s on main', (_name, table, reason) => {
    const world = good(REPO, table);
    expect(judge(world)).toEqual([reason]);
  });

  const UNREADABLE_APP_FILES: [string, unknown][] = [
    ['gates.app.json is not valid JSON', { content: Buffer.from('{ this is not json').toString('base64') }],
    ['gates.app.json is valid JSON without paths', { content: b64({}) }],
    ['gates.app.json has a paths key that is not an object', { content: b64({ paths: ['src/**'] }) }],
    ['gates.app.json cannot be read for a reason other than 404', new Error('gh: HTTP 500')],
  ];

  test.each(UNREADABLE_APP_FILES)('agent-samenvoegen/AC-3: %s', (_name, answer) => {
    expect(app(putApp(APP, answer))).toEqual([UNREADABLE]);
  });

  test('agent-samenvoegen/AC-3: a gates.app.json that does not exist (404) counts as empty: only the path table of the template counts', () => {
    expect(app()).toEqual([]);
    expect(app(putFiles(APP, files('package.json')))).toEqual([isProtected('package.json')]);
    expect(app(putFiles(APP, files('src/x.test.ts', 'src/web/x.tsx')))).toEqual([]);
  });

  test('agent-samenvoegen/AC-3: also without a reason from elsewhere, unreadable gives exactly one reason and no write action', () => {
    const parsed: string[] = [];
    const world = templateWorld();
    putFiles(REPO, 'broken')(world);
    expect(judge(world, REPO, parsed)).toEqual([UNREADABLE]);
    // Read only: every endpoint is a GET without a write prefix.
    expect(parsed.filter((endpoint) => /merge|-X/.test(endpoint))).toEqual([]);
  });
});

describe('agent-samenvoegen/AC-3 rows from .claude/gates.app.json on main', () => {
  const row = (glob: string, value: Record<string, string>) => ({ content: b64({ paths: { [glob]: value } }) });

  test('agent-samenvoegen/AC-3: a row with decision-pr makes the path protected, without the row it is free', () => {
    const change = putFiles(APP, files('src/billing/x.ts'));
    expect(app(change)).toEqual([]);
    expect(app(change, putApp(APP, row('src/billing/**', { decision: 'decision-pr' })))).toEqual([
      isProtected('src/billing/x.ts'),
    ]);
  });

  test('agent-samenvoegen/AC-3: a row with write beforeReview makes the path protected', () => {
    const change = putFiles(APP, files('src/web/instellingen/x.tsx'));
    expect(app(change, putApp(APP, row('src/web/instellingen/**', { write: 'beforeReview' })))).toEqual([
      isProtected('src/web/instellingen/x.tsx'),
    ]);
  });

  test.each([
    ['owner', { decision: 'owner' }],
    ['gate', { write: 'gate' }],
  ])('agent-samenvoegen/AC-3: a row with only %s does not make the path protected', (_name, value) => {
    const change = putFiles(APP, files('src/web/eigen/x.tsx'));
    expect(app(change, putApp(APP, row('src/web/eigen/**', value)))).toEqual([]);
  });
});

describe('agent-samenvoegen/AC-4 merging', () => {
  test('agent-samenvoegen/AC-4: without a reason from the mode, the PR, the path check, the checks and main the list is empty', () => {
    expect(template()).toEqual([]);
    expect(app()).toEqual([]);
  });

  test('agent-samenvoegen/AC-4: a mode other than non-critical stops first, without reading the files', () => {
    const parsed: string[] = [];
    const world = good(REPO, { ...TEMPLATE_TABLE, merge: 'owner' });
    putFiles(REPO, files('docs/new-app.md'))(world);
    const reasons = judge(world, REPO, parsed);
    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toMatch(/mode/);
    expect(parsed).not.toContain(`repos/${REPO}/pulls/7/files`);
  });

  test('agent-samenvoegen/AC-4: a protected path and a failed check give both reasons, the path reason first', () => {
    const red = put(REPO, `commits/${HEAD}/check-runs`, {
      check_runs: [check('gate:fast', HEAD, { conclusion: 'failure' }), check('check-core', HEAD)],
    });
    const reasons = template(putFiles(REPO, files('docs/new-app.md')), red);
    expect(reasons).toHaveLength(2);
    expect(reasons[0]).toBe(isProtected('docs/new-app.md'));
    expect(reasons[1]).toMatch(/required checks not green/);
  });

  test('agent-samenvoegen/AC-4: the order is PR, path check, checks of the head, main; no early return', () => {
    const closed = put(REPO, 'pulls/7', {
      state: 'closed',
      draft: false,
      base: { ref: 'main' },
      head: { sha: HEAD, repo: { full_name: REPO } },
    });
    const headRed = put(REPO, `commits/${HEAD}/check-runs`, {
      check_runs: [check('gate:fast', HEAD, { conclusion: 'failure' }), check('check-core', HEAD)],
    });
    const mainRed = put(REPO, `commits/${MAIN}/check-runs?filter=all`, {
      check_runs: [check('gate:fast', MAIN, { conclusion: 'failure' })],
    });
    const reasons = template(putFiles(REPO, files('package.json')), closed, headRed, mainRed);
    expect(reasons).toHaveLength(4);
    expect(reasons[0]).toMatch(/not open/);
    expect(reasons[1]).toBe(isProtected('package.json'));
    expect(reasons[2]).toMatch(/required checks not green/);
    expect(reasons[3]).toMatch(/main is not green/);
  });

  test('agent-samenvoegen/AC-4: a PR with a protected path and green checks gives only the path reason', () => {
    expect(template(putFiles(REPO, files('scripts/x.mjs')))).toEqual([isProtected('scripts/x.mjs')]);
  });

  test('agent-samenvoegen/AC-4: the existing closing lines stay: the notice and the sample line', () => {
    expect(prMerge.closingLines(7, HEAD)).toEqual([
      `PR #7 merged at ${HEAD}. Report PR and SHA in the thread and follow the CI on main (ADR 0069 point 5).`,
      prMerge.SAMPLE,
    ]);
  });
});

describe('agent-samenvoegen/AC-4 the boundary check of templateregime AC-14 no longer exists', () => {
  test.each(['grensRedenen', 'REDEN_GEEN_REVIEW', 'REDEN_BYPASS', 'REDEN_CODEOWNERS', 'REDEN_ONLEESBAAR'])(
    'agent-samenvoegen/AC-4: %s is no longer an export',
    (name) => {
      expect(Object.keys(prMerge)).toContain('judgeMerge');
      expect(Object.keys(prMerge)).not.toContain(name);
    },
  );

  test('agent-samenvoegen/AC-4: a world without any ruleset endpoint gives no reason and reads none', () => {
    const parsed: string[] = [];
    expect(judge(templateWorld(), REPO, parsed)).toEqual([]);
    expect(parsed.filter((endpoint) => /rules\/branches|rulesets|codeowners/.test(endpoint))).toEqual([]);
  });

  test('agent-samenvoegen/AC-4: a ruleset without review, with a bypass and with errors in CODEOWNERS gives no reason', () => {
    const world = templateWorld();
    put(REPO, 'rules/branches/main', [
      { type: 'pull_request', ruleset_id: 1, parameters: { require_code_owner_review: false } },
    ])(world);
    put(REPO, 'rulesets/1', { current_user_can_bypass: 'always' })(world);
    put(REPO, `codeowners/errors?ref=${MAIN}`, {
      errors: [{ kind: 'Unknown owner', path: '.github/CODEOWNERS', line: 5 }],
    })(world);
    expect(judge(world)).toEqual([]);
  });

  test('agent-samenvoegen/AC-4: the merge script no longer names the endpoints of the ruleset and of CODEOWNERS', () => {
    const source = readFileSync(path.join(ROOT, 'scripts/kit/pr-merge.mjs'), 'utf8');
    const pattern = /rules\/branches|codeowners\/errors|rulesets\/|current_user_can_bypass|require_code_owner_review/g;
    const forms = [
      'repos/x/rules/branches/main',
      'repos/x/codeowners/errors?ref=y',
      'repos/x/rulesets/1',
      'current_user_can_bypass',
      'require_code_owner_review',
    ];
    // The pattern recognises every form, and does not hit the endpoints that remain.
    expect(forms.filter((form) => [...form.matchAll(pattern)].length === 0)).toEqual([]);
    expect(['repos/x/commits/y/check-runs', 'repos/x/branches/main'].flatMap((s) => [...s.matchAll(pattern)])).toEqual(
      [],
    );
    // An assertion on the hits, so the case fails on an assertion as long as the limit check is in the script.
    expect([...source.matchAll(pattern)].map((hit) => hit[0])).toEqual([]);
  });
});

describe('agent-samenvoegen/AC-6 withdrawn parts', () => {
  test.each(['scripts/kit/agent-token.mjs', 'test/scripts/agent-token.test.ts', 'test/scripts/merge-ruleset.test.ts'])(
    'agent-samenvoegen/AC-6: %s no longer exists',
    (file) => {
      expect([file].filter((name) => existsSync(path.join(ROOT, name)))).toEqual([]);
    },
  );

  test('agent-samenvoegen/AC-6: the spec of the token script is removed', () => {
    const spec = path.join(ROOT, 'docs/template/specs', `${['agent', 'token'].join('-')}.md`);
    expect(existsSync(spec)).toBe(false);
  });

  describe('templateregime: AC-1, AC-6, AC-7 (content check) and AC-14 are marked as withdrawn by ADR 0093', () => {
    const spec = readFileSync(path.join(ROOT, 'docs/template/specs/templateregime.md'), 'utf8');
    // The block of one AC: from its heading to the heading of the next AC.
    function block(number: number): string {
      const begin = spec.indexOf(`- **templateregime/AC-${String(number)}**`);
      const next = spec.indexOf('- **templateregime/AC-', begin + 1);
      return begin === -1 ? '' : spec.slice(begin, next === -1 ? undefined : next);
    }

    // CHANGED (english-conversion-docs/AC-15): deel N translated templateregime.md, so the blocks pin ADR 0093 with the
    // English key words `withdrawn` and `content check`; both patterns are red on the Dutch base of the spec.
    test.each([1, 6, 7, 14])(
      'agent-samenvoegen/AC-6: templateregime/AC-%i refers to ADR 0093 as withdrawn',
      (number) => {
        expect(block(number)).toMatch(/withdrawn[^.]{0,80}ADR 0093|ADR 0093[^.]{0,80}withdrawn/i); // CHANGED (english-conversion-docs/AC-15, AC text holds)
      },
    );

    test('agent-samenvoegen/AC-6: at templateregime/AC-7 the marking is at the part about the content check', () => {
      expect(block(7)).toMatch(/content check[\s\S]{0,400}ADR 0093|ADR 0093[\s\S]{0,400}content check/i); // CHANGED (english-conversion-docs/AC-15, AC text holds)
    });
  });
});
