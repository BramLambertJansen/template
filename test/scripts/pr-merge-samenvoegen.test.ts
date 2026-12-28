import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { samengevoegd } from '../../rails/hooks/lib/padtabel.mjs';
import * as prMerge from '../../scripts/kit/pr-merge.mjs';

// spec agent-samenvoegen (docs/template/specs/agent-samenvoegen.md, ADR 0093), tests before the build: the merge
// script decides on the path table again. AC-1 and AC-2 test the pure function `beschermdPad(pad, tabel, repo)`
// (`tabel` = the combined raw gates content, `repo` = `owner/naam`; gives `true` or `false`); AC-3 and AC-4 test
// `beoordeelMerge` with a fake API per endpoint, like test/scripts/pr-merge.test.ts. AC-5 is in
// test/scripts/github-ruleset-templateregime.test.ts. AC-7 is withdrawn (process evidence, ADR 0100).
//
// Conventions the build follows (they follow from the spec, but the spec names no exact form):
// - a 404 from GitHub is, in the fake API, an Error with "HTTP 404" in the message (that is how `gh api` reports it);
//   any other error on `gates.app.json` means it cannot be read, so a reason;
// - `beschermdPad` throws on a path table that cannot be read (old form without `paden`); `beoordeelMerge` catches
//   that.
const ROOT = path.join(import.meta.dirname, '../..');
const REPO = 'BramLambertJansen/template';
const APP = 'owner/app';
const HEAD = 'a'.repeat(40);
const MAIN = 'b'.repeat(40);
const ACTIONS = 15368;
const VEREIST = ['gate:fast', 'check-core'];
const b64 = (waarde: unknown) => Buffer.from(JSON.stringify(waarde)).toString('base64');
const NIET_GEVONDEN = new Error('gh: Not Found (HTTP 404)');

function alsObject(ruw: unknown): Record<string, unknown> {
  if (typeof ruw !== 'object' || ruw === null || Array.isArray(ruw)) throw new Error('expected an object');
  return Object.fromEntries(Object.entries(ruw));
}

const ECHT: unknown = JSON.parse(readFileSync(path.join(ROOT, '.claude/gates.json'), 'utf8'));
// The path table of the template: the real gates.json with `onderhoud.repository` equal to REPO. Set explicitly,
// because `pnpm app:init` removes `onderhoud`: in an app (and in check:new-resource, which runs app:init) the file
// lacks it.
const TEMPLATE_TABEL = { ...alsObject(ECHT), merge: 'niet-kritiek', onderhoud: { repository: REPO } };
// The same table without `onderhoud`: this is what the path table of an app looks like.
const APP_TABEL = Object.fromEntries(Object.entries(TEMPLATE_TABEL).filter(([sleutel]) => sleutel !== 'onderhoud'));

function beschermdPad(pad: string, tabel: unknown, repo: string): unknown {
  const functie: unknown = Reflect.get(prMerge, 'beschermdPad');
  expect(typeof functie, 'beschermdPad is an export of scripts/kit/pr-merge.mjs').toBe('function');
  return typeof functie === 'function' ? Reflect.apply(functie, undefined, [pad, tabel, repo]) : undefined;
}

// The paths that do not get exactly `false` (so also on a missing or wrong outcome): an empty list is correct.
function nietVrij(paden: string[], tabel: unknown, repo: string): string[] {
  return paden.filter((pad) => beschermdPad(pad, tabel, repo) !== false);
}

describe('agent-samenvoegen/AC-1 padtoets, template', () => {
  test('agent-samenvoegen/AC-1: src/web/x.tsx and docs/x.md are free (decision agent)', () => {
    expect(nietVrij(['src/web/x.tsx', 'docs/x.md'], TEMPLATE_TABEL, REPO)).toEqual([]);
  });

  // CHANGED (roadmap-removed, ADR 0134): the cases that need a protected .md file use docs/nieuwe-app.md (level gate);
  // without its row docs/roadmap.md falls under docs/**, which an agent may land.
  test.each(['docs/nieuwe-app.md', 'src/x.test.ts', 'scripts/x.mjs', 'package.json', 'LICENSE'])(
    'agent-samenvoegen/AC-1: %s is protected (decision not agent, or no matching glob)',
    (pad) => {
      expect(beschermdPad(pad, TEMPLATE_TABEL, REPO)).toBe(true);
    },
  );
});

describe('agent-samenvoegen/AC-2 padtoets, app', () => {
  const VRIJ = [
    'src/x.test.ts',
    'test/x.test.ts',
    'docs/nieuwe-app.md',
    'docs/specs/x.md',
    'src/api/app.ts',
    'deploy/x/y.ts',
    'src/web/x.tsx',
  ];
  const BESCHERMD = [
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
    expect(nietVrij(VRIJ, APP_TABEL, REPO)).toEqual([]);
  });

  test.each(BESCHERMD)('agent-samenvoegen/AC-2: %s is protected in a path table without maintenance', (pad) => {
    expect(beschermdPad(pad, APP_TABEL, REPO)).toBe(true);
  });

  test('agent-samenvoegen/AC-2: also with maintenance of another repository the narrow list of an app counts', () => {
    expect(beschermdPad('src/x.test.ts', TEMPLATE_TABEL, APP)).toBe(false);
    expect(beschermdPad('docs/nieuwe-app.md', TEMPLATE_TABEL, APP)).toBe(false);
    expect(beschermdPad('scripts/x.mjs', TEMPLATE_TABEL, APP)).toBe(true);
    expect(beschermdPad('src/core/web/x.tsx', TEMPLATE_TABEL, APP)).toBe(true);
  });

  test('agent-samenvoegen/AC-2: the same path table with maintenance equal to the repository is the broad list of the template', () => {
    expect(beschermdPad('src/x.test.ts', TEMPLATE_TABEL, REPO)).toBe(true);
    expect(beschermdPad('src/x.test.ts', TEMPLATE_TABEL, APP)).toBe(false);
  });

  describe('rows from .claude/gates.app.json, strictest wins', () => {
    const MET_APP_RIJEN = samengevoegd(APP_TABEL, {
      paden: {
        'src/billing/**': { besluit: 'besluit-pr' },
        'src/web/instellingen/**': { schrijven: 'voorReview' },
        'src/web/eigenaar/**': { besluit: 'eigenaar' },
        'src/web/gate/**': { schrijven: 'gate' },
      },
    });

    test.each(['src/billing/x.ts', 'src/web/instellingen/x.tsx'])(
      'agent-samenvoegen/AC-2: %s is made protected by a row with besluit-pr or schrijven voorReview',
      (pad) => {
        expect(beschermdPad(pad, MET_APP_RIJEN, REPO)).toBe(true);
      },
    );

    test('agent-samenvoegen/AC-2: a row with only eigenaar or gate does not make a path protected', () => {
      const paden = ['src/web/eigenaar/x.tsx', 'src/web/gate/x.tsx', 'src/web/x.tsx'];
      expect(nietVrij(paden, MET_APP_RIJEN, REPO)).toEqual([]);
    });
  });
});

// The fake API per endpoint, like test/scripts/pr-merge.test.ts. A value that is an Error is thrown; `Paginas`
// delivers a list per page of 100.
class Paginas {
  readonly items: unknown[];

  constructor(items: unknown[]) {
    this.items = items;
  }
}

type Wereld = Record<string, unknown>;

function check(name: string, sha: string, extra: Record<string, unknown> = {}) {
  return { id: 1, name, head_sha: sha, status: 'completed', conclusion: 'success', app: { id: ACTIONS }, ...extra };
}

const bestanden = (...paden: string[]) => paden.map((filename) => ({ filename, status: 'modified' }));

function goed(repo: string, gates: unknown): Wereld {
  const sleutel = (rest: string) => `repos/${repo}/${rest}`;
  return {
    [sleutel('branches/main')]: { commit: { sha: MAIN } },
    [sleutel(`contents/.claude/gates.json?ref=${MAIN}`)]: { content: b64(gates) },
    [sleutel(`contents/.claude/gates.app.json?ref=${MAIN}`)]: NIET_GEVONDEN,
    [sleutel(`contents/.claude/decisions.json?ref=${MAIN}`)]: { content: b64({ requiredChecks: VEREIST }) },
    [sleutel('pulls/7')]: {
      state: 'open',
      draft: false,
      base: { ref: 'main' },
      head: { sha: HEAD, repo: { full_name: repo } },
    },
    [sleutel('pulls/7/files')]: bestanden('src/web/x.tsx'),
    [sleutel(`commits/${HEAD}/check-runs`)]: { check_runs: VEREIST.map((naam) => check(naam, HEAD)) },
    [sleutel(`commits/${MAIN}/check-runs?filter=all`)]: { check_runs: [check('gate:fast', MAIN)] },
  };
}

const templateWereld = () => goed(REPO, TEMPLATE_TABEL);
const appWereld = () => goed(APP, APP_TABEL);

const zet = (repo: string, rest: string, waarde: unknown) => (w: Wereld) => {
  w[`repos/${repo}/${rest}`] = waarde;
};
const zetBestanden = (repo: string, lijst: unknown) => zet(repo, 'pulls/7/files', lijst);
const zetApp = (repo: string, waarde: unknown) => zet(repo, `contents/.claude/gates.app.json?ref=${MAIN}`, waarde);

function api(wereld: Wereld, gelezen: string[] = []) {
  return (endpoint: string) => {
    const sleutel = endpoint.replace(/[?&]per_page=100&page=\d+$/, '');
    const pagina = Number(/[?&]page=(\d+)$/.exec(endpoint)?.[1] ?? '1');
    gelezen.push(sleutel);
    if (!(sleutel in wereld)) throw new Error(`unknown endpoint ${sleutel}`);
    const waarde = wereld[sleutel];
    if (waarde instanceof Error) throw waarde;
    return waarde instanceof Paginas ? waarde.items.slice((pagina - 1) * 100, pagina * 100) : waarde;
  };
}

function beoordeel(wereld: Wereld, repo = REPO, gelezen: string[] = []): string[] {
  return prMerge.beoordeelMerge(api(wereld, gelezen), { repo, nummer: 7, head: HEAD }).redenen;
}

function beoordeelMet(maak: () => Wereld, repo: string, ...aanpassingen: ((w: Wereld) => void)[]): string[] {
  const wereld = maak();
  for (const aanpassing of aanpassingen) aanpassing(wereld);
  return beoordeel(wereld, repo);
}

const template = (...aanpassingen: ((w: Wereld) => void)[]) => beoordeelMet(templateWereld, REPO, ...aanpassingen);
const app = (...aanpassingen: ((w: Wereld) => void)[]) => beoordeelMet(appWereld, APP, ...aanpassingen);

const ONLEESBAAR = 'the files of the PR or the path table on main cannot be read: the owner lands it';
const beschermd = (paden: string) => `touches a protected path (${paden}): the owner lands it`;

describe('agent-samenvoegen/AC-3 the path check on the files of the PR', () => {
  test('agent-samenvoegen/AC-3: a PR with only free files gives no reason', () => {
    expect(template()).toEqual([]);
  });

  test('agent-samenvoegen/AC-3: the files come from repos/<repo>/pulls/<nr>/files, the path table from the head of main', () => {
    const gelezen: string[] = [];
    beoordeel(templateWereld(), REPO, gelezen);
    expect(gelezen).toContain(`repos/${REPO}/pulls/7/files`);
    expect(gelezen).toContain(`repos/${REPO}/contents/.claude/gates.json?ref=${MAIN}`);
  });

  test('agent-samenvoegen/AC-3: a protected path gives exactly the reason with that path', () => {
    expect(template(zetBestanden(REPO, bestanden('src/web/x.tsx', 'docs/nieuwe-app.md', 'docs/x.md')))).toEqual([
      beschermd('docs/nieuwe-app.md'),
    ]);
  });

  test('agent-samenvoegen/AC-3: renaming a protected path to a free path is protected (previous_filename)', () => {
    const hernoemd = [{ filename: 'docs/x.md', previous_filename: 'docs/nieuwe-app.md', status: 'renamed' }];
    const redenen = template(zetBestanden(REPO, hernoemd));
    expect(redenen).toHaveLength(1);
    expect(redenen[0]).toMatch(/^touches a protected path \(.*docs\/nieuwe-app\.md.*\): the owner lands it$/);
  });

  test('agent-samenvoegen/AC-3: renaming a free path to a protected path is protected (filename)', () => {
    const hernoemd = [{ filename: 'scripts/x.mjs', previous_filename: 'docs/x.md', status: 'renamed' }];
    expect(template(zetBestanden(REPO, hernoemd))).toEqual([beschermd('scripts/x.mjs')]);
  });

  test('agent-samenvoegen/AC-3: renaming a free path to a free path gives no reason', () => {
    const hernoemd = [{ filename: 'docs/y.md', previous_filename: 'docs/x.md', status: 'renamed' }];
    expect(template(zetBestanden(REPO, hernoemd))).toEqual([]);
  });

  test('agent-samenvoegen/AC-3: at most five paths: with exactly five all five are listed, without "and <n> more"', () => {
    const vijf = ['docs/nieuwe-app.md', 'package.json', 'scripts/a.mjs', 'scripts/b.mjs', 'scripts/c.mjs'];
    expect(template(zetBestanden(REPO, bestanden(...vijf)))).toEqual([beschermd(vijf.join(', '))]);
  });

  test('agent-samenvoegen/AC-3: with seven protected paths the first five are listed, then ", and 2 more"', () => {
    const zeven = [
      'docs/nieuwe-app.md',
      'package.json',
      'scripts/a.mjs',
      'scripts/b.mjs',
      'scripts/c.mjs',
      'scripts/d.mjs',
      'scripts/e.mjs',
    ];
    expect(template(zetBestanden(REPO, bestanden(...zeven)))).toEqual([
      beschermd('docs/nieuwe-app.md, package.json, scripts/a.mjs, scripts/b.mjs, scripts/c.mjs, and 2 more'),
    ]);
  });

  test('agent-samenvoegen/AC-3: free files are not in the list and do not count toward "more"', () => {
    const zes = [
      'docs/nieuwe-app.md',
      'package.json',
      'scripts/a.mjs',
      'scripts/b.mjs',
      'scripts/c.mjs',
      'scripts/d.mjs',
    ];
    const gemengd = bestanden('src/web/x.tsx', ...zes.slice(0, 3), 'docs/x.md', ...zes.slice(3), 'src/web/y.tsx');
    expect(template(zetBestanden(REPO, gemengd))).toEqual([
      beschermd('docs/nieuwe-app.md, package.json, scripts/a.mjs, scripts/b.mjs, scripts/c.mjs, and 1 more'),
    ]);
  });

  test('agent-samenvoegen/AC-3: all pages are read: a protected path on the second page counts', () => {
    const vrij = Array.from({ length: 119 }, (_, i) => `src/web/free${String(i)}.tsx`);
    const lijst = new Paginas(bestanden(...vrij, 'package.json', 'src/web/laatste.tsx'));
    expect(template(zetBestanden(REPO, lijst))).toEqual([beschermd('package.json')]);
  });

  test('agent-samenvoegen/AC-3: the path check reads the files in an app the same way', () => {
    expect(app(zetBestanden(APP, bestanden('src/web/x.tsx', 'src/core/api/auth/x.ts')))).toEqual([
      beschermd('src/core/api/auth/x.ts'),
    ]);
    expect(app(zetBestanden(APP, bestanden('src/x.test.ts', 'docs/nieuwe-app.md', 'src/web/x.tsx')))).toEqual([]);
  });
});

describe('agent-samenvoegen/AC-3 unreadable: the owner lands it', () => {
  const ONLEESBARE_LIJSTEN: [string, unknown][] = [
    ['the list is not a list', 'broken'],
    ['the call for the list fails', new Error('gh: HTTP 502')],
    ['a file without filename', [{ status: 'modified' }]],
    [
      'a file without filename next to a free file',
      [...bestanden('src/web/x.tsx'), { previous_filename: 'docs/x.md' }],
    ],
    ['a filename that is not text', [{ filename: 7 }]],
    ['an item that is not an object', ['src/web/x.tsx']],
  ];

  test.each(ONLEESBARE_LIJSTEN)('agent-samenvoegen/AC-3: %s', (_naam, lijst) => {
    expect(template(zetBestanden(REPO, lijst))).toEqual([ONLEESBAAR]);
  });

  test('agent-samenvoegen/AC-3: more than ten pages (1001 files) cannot be read', () => {
    const veel = new Paginas(bestanden(...Array.from({ length: 1001 }, (_, i) => `src/web/free${String(i)}.tsx`)));
    expect(template(zetBestanden(REPO, veel))).toEqual([ONLEESBAAR]);
  });

  const ONLEESBARE_TABELLEN: [string, unknown][] = [
    ['a path table in the old form, without paths', { merge: 'niet-kritiek', gates: ['src/**'] }],
    ['a path table whose paths key is not an object', { merge: 'niet-kritiek', paden: 'src/**' }],
  ];

  test.each(ONLEESBARE_TABELLEN)('agent-samenvoegen/AC-3: %s on main', (_naam, tabel) => {
    const wereld = goed(REPO, tabel);
    expect(beoordeel(wereld)).toEqual([ONLEESBAAR]);
  });

  const ONLEESBARE_APP_BESTANDEN: [string, unknown][] = [
    ['gates.app.json is not valid JSON', { content: Buffer.from('{ this is not json').toString('base64') }],
    ['gates.app.json is valid JSON without paths', { content: b64({}) }],
    ['gates.app.json has a paths key that is not an object', { content: b64({ paden: ['src/**'] }) }],
    ['gates.app.json cannot be read for a reason other than 404', new Error('gh: HTTP 500')],
  ];

  test.each(ONLEESBARE_APP_BESTANDEN)('agent-samenvoegen/AC-3: %s', (_naam, antwoord) => {
    expect(app(zetApp(APP, antwoord))).toEqual([ONLEESBAAR]);
  });

  test('agent-samenvoegen/AC-3: a gates.app.json that does not exist (404) counts as empty: only the path table of the template counts', () => {
    expect(app()).toEqual([]);
    expect(app(zetBestanden(APP, bestanden('package.json')))).toEqual([beschermd('package.json')]);
    expect(app(zetBestanden(APP, bestanden('src/x.test.ts', 'src/web/x.tsx')))).toEqual([]);
  });

  test('agent-samenvoegen/AC-3: also without a reason from elsewhere, unreadable gives exactly one reason and no write action', () => {
    const gelezen: string[] = [];
    const wereld = templateWereld();
    zetBestanden(REPO, 'broken')(wereld);
    expect(beoordeel(wereld, REPO, gelezen)).toEqual([ONLEESBAAR]);
    // Read only: every endpoint is a GET without a write prefix.
    expect(gelezen.filter((endpoint) => /merge|-X/.test(endpoint))).toEqual([]);
  });
});

describe('agent-samenvoegen/AC-3 rows from .claude/gates.app.json on main', () => {
  const rij = (glob: string, waarde: Record<string, string>) => ({ content: b64({ paden: { [glob]: waarde } }) });

  test('agent-samenvoegen/AC-3: a row with besluit-pr makes the path protected, without the row it is free', () => {
    const wijziging = zetBestanden(APP, bestanden('src/billing/x.ts'));
    expect(app(wijziging)).toEqual([]);
    expect(app(wijziging, zetApp(APP, rij('src/billing/**', { besluit: 'besluit-pr' })))).toEqual([
      beschermd('src/billing/x.ts'),
    ]);
  });

  test('agent-samenvoegen/AC-3: a row with schrijven voorReview makes the path protected', () => {
    const wijziging = zetBestanden(APP, bestanden('src/web/instellingen/x.tsx'));
    expect(app(wijziging, zetApp(APP, rij('src/web/instellingen/**', { schrijven: 'voorReview' })))).toEqual([
      beschermd('src/web/instellingen/x.tsx'),
    ]);
  });

  test.each([
    ['eigenaar', { besluit: 'eigenaar' }],
    ['gate', { schrijven: 'gate' }],
  ])('agent-samenvoegen/AC-3: a row with only %s does not make the path protected', (_naam, waarde) => {
    const wijziging = zetBestanden(APP, bestanden('src/web/eigen/x.tsx'));
    expect(app(wijziging, zetApp(APP, rij('src/web/eigen/**', waarde)))).toEqual([]);
  });
});

describe('agent-samenvoegen/AC-4 merging', () => {
  test('agent-samenvoegen/AC-4: without a reason from the mode, the PR, the path check, the checks and main the list is empty', () => {
    expect(template()).toEqual([]);
    expect(app()).toEqual([]);
  });

  test('agent-samenvoegen/AC-4: a mode other than non-critical stops first, without reading the files', () => {
    const gelezen: string[] = [];
    const wereld = goed(REPO, { ...TEMPLATE_TABEL, merge: 'eigenaar' });
    zetBestanden(REPO, bestanden('docs/nieuwe-app.md'))(wereld);
    const redenen = beoordeel(wereld, REPO, gelezen);
    expect(redenen).toHaveLength(1);
    expect(redenen[0]).toMatch(/mode/);
    expect(gelezen).not.toContain(`repos/${REPO}/pulls/7/files`);
  });

  test('agent-samenvoegen/AC-4: a protected path and a failed check give both reasons, the path reason first', () => {
    const rood = zet(REPO, `commits/${HEAD}/check-runs`, {
      check_runs: [check('gate:fast', HEAD, { conclusion: 'failure' }), check('check-core', HEAD)],
    });
    const redenen = template(zetBestanden(REPO, bestanden('docs/nieuwe-app.md')), rood);
    expect(redenen).toHaveLength(2);
    expect(redenen[0]).toBe(beschermd('docs/nieuwe-app.md'));
    expect(redenen[1]).toMatch(/required checks not green/);
  });

  test('agent-samenvoegen/AC-4: the order is PR, path check, checks of the head, main; no early return', () => {
    const gesloten = zet(REPO, 'pulls/7', {
      state: 'closed',
      draft: false,
      base: { ref: 'main' },
      head: { sha: HEAD, repo: { full_name: REPO } },
    });
    const headRood = zet(REPO, `commits/${HEAD}/check-runs`, {
      check_runs: [check('gate:fast', HEAD, { conclusion: 'failure' }), check('check-core', HEAD)],
    });
    const mainRood = zet(REPO, `commits/${MAIN}/check-runs?filter=all`, {
      check_runs: [check('gate:fast', MAIN, { conclusion: 'failure' })],
    });
    const redenen = template(zetBestanden(REPO, bestanden('package.json')), gesloten, headRood, mainRood);
    expect(redenen).toHaveLength(4);
    expect(redenen[0]).toMatch(/not open/);
    expect(redenen[1]).toBe(beschermd('package.json'));
    expect(redenen[2]).toMatch(/required checks not green/);
    expect(redenen[3]).toMatch(/main is not green/);
  });

  test('agent-samenvoegen/AC-4: a PR with a protected path and green checks gives only the path reason', () => {
    expect(template(zetBestanden(REPO, bestanden('scripts/x.mjs')))).toEqual([beschermd('scripts/x.mjs')]);
  });

  test('agent-samenvoegen/AC-4: the existing closing lines stay: the notice and the sample line', () => {
    expect(prMerge.slotRegels(7, HEAD)).toEqual([
      `PR #7 merged at ${HEAD}. Report PR and SHA in the thread and follow the CI on main (ADR 0069 point 5).`,
      prMerge.STEEKPROEF,
    ]);
  });
});

describe('agent-samenvoegen/AC-4 the boundary check of templateregime AC-14 no longer exists', () => {
  test.each(['grensRedenen', 'REDEN_GEEN_REVIEW', 'REDEN_BYPASS', 'REDEN_CODEOWNERS', 'REDEN_ONLEESBAAR'])(
    'agent-samenvoegen/AC-4: %s is no longer an export',
    (naam) => {
      expect(Object.keys(prMerge)).toContain('beoordeelMerge');
      expect(Object.keys(prMerge)).not.toContain(naam);
    },
  );

  test('agent-samenvoegen/AC-4: a world without any ruleset endpoint gives no reason and reads none', () => {
    const gelezen: string[] = [];
    expect(beoordeel(templateWereld(), REPO, gelezen)).toEqual([]);
    expect(gelezen.filter((endpoint) => /rules\/branches|rulesets|codeowners/.test(endpoint))).toEqual([]);
  });

  test('agent-samenvoegen/AC-4: a ruleset without review, with a bypass and with errors in CODEOWNERS gives no reason', () => {
    const wereld = templateWereld();
    zet(REPO, 'rules/branches/main', [
      { type: 'pull_request', ruleset_id: 1, parameters: { require_code_owner_review: false } },
    ])(wereld);
    zet(REPO, 'rulesets/1', { current_user_can_bypass: 'always' })(wereld);
    zet(REPO, `codeowners/errors?ref=${MAIN}`, {
      errors: [{ kind: 'Unknown owner', path: '.github/CODEOWNERS', line: 5 }],
    })(wereld);
    expect(beoordeel(wereld)).toEqual([]);
  });

  test('agent-samenvoegen/AC-4: the merge script no longer names the endpoints of the ruleset and of CODEOWNERS', () => {
    const bron = readFileSync(path.join(ROOT, 'scripts/kit/pr-merge.mjs'), 'utf8');
    const patroon = /rules\/branches|codeowners\/errors|rulesets\/|current_user_can_bypass|require_code_owner_review/g;
    const vormen = [
      'repos/x/rules/branches/main',
      'repos/x/codeowners/errors?ref=y',
      'repos/x/rulesets/1',
      'current_user_can_bypass',
      'require_code_owner_review',
    ];
    // The pattern recognises every form, and does not hit the endpoints that remain.
    expect(vormen.filter((vorm) => [...vorm.matchAll(patroon)].length === 0)).toEqual([]);
    expect(['repos/x/commits/y/check-runs', 'repos/x/branches/main'].flatMap((s) => [...s.matchAll(patroon)])).toEqual(
      [],
    );
    // An assertion on the hits, so the case fails on an assertion as long as the limit check is in the script.
    expect([...bron.matchAll(patroon)].map((treffer) => treffer[0])).toEqual([]);
  });
});

describe('agent-samenvoegen/AC-6 withdrawn parts', () => {
  test.each(['scripts/kit/agent-token.mjs', 'test/scripts/agent-token.test.ts', 'test/scripts/merge-ruleset.test.ts'])(
    'agent-samenvoegen/AC-6: %s no longer exists',
    (bestand) => {
      expect([bestand].filter((naam) => existsSync(path.join(ROOT, naam)))).toEqual([]);
    },
  );

  test('agent-samenvoegen/AC-6: the spec of the token script is removed', () => {
    const spec = path.join(ROOT, 'docs/template/specs', `${['agent', 'token'].join('-')}.md`);
    expect(existsSync(spec)).toBe(false);
  });

  describe('templateregime: AC-1, AC-6, AC-7 (content check) and AC-14 are marked as withdrawn by ADR 0093', () => {
    const spec = readFileSync(path.join(ROOT, 'docs/template/specs/templateregime.md'), 'utf8');
    // The block of one AC: from its heading to the heading of the next AC.
    function blok(nummer: number): string {
      const begin = spec.indexOf(`- **templateregime/AC-${String(nummer)}**`);
      const volgende = spec.indexOf('- **templateregime/AC-', begin + 1);
      return begin === -1 ? '' : spec.slice(begin, volgende === -1 ? undefined : volgende);
    }

    // CHANGED (english-conversion-docs/AC-15): deel N translated templateregime.md, so the blocks pin ADR 0093 with the
    // English key words `withdrawn` and `content check`; both patterns are red on the Dutch base of the spec.
    test.each([1, 6, 7, 14])(
      'agent-samenvoegen/AC-6: templateregime/AC-%i refers to ADR 0093 as withdrawn',
      (nummer) => {
        expect(blok(nummer)).toMatch(/withdrawn[^.]{0,80}ADR 0093|ADR 0093[^.]{0,80}withdrawn/i); // CHANGED (english-conversion-docs/AC-15)
      },
    );

    test('agent-samenvoegen/AC-6: at templateregime/AC-7 the marking is at the part about the content check', () => {
      expect(blok(7)).toMatch(/content check[\s\S]{0,400}ADR 0093|ADR 0093[\s\S]{0,400}content check/i); // CHANGED (english-conversion-docs/AC-15)
    });
  });
});
