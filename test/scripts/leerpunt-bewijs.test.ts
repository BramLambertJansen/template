import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import {
  bewijsPlan,
  graphqlData,
  leesLeerpuntSectie,
  leesVitest,
  metExit,
  runOordeel,
  typeUitslag,
} from '../../scripts/kit/leerpunt.mjs';
import {
  diffPaden,
  leesGesloten,
  opdracht,
  TYPE_CONFIG,
  typeConfig,
  zonderToken,
} from '../../scripts/kit/leerpunt-bewijs.mjs';

// Evidence job for a PR that closes a lesson (ADR 0078 points 1 and 2, spec leerlus-bewijs AC-1 to AC-4).
const sectie = (...regels: string[]) =>
  ['## Samenvatting', '', 'text', '', '## Leerpunt', '', ...regels, '', '## Test'].join('\n');
const LP = (nummer: number) => ({ nummer, labels: ['leerpunt'] });
const plan = (body: string, diff: string[] = [], gesloten = [LP(9)]) => bewijsPlan({ gesloten, body, diff });

// Vitest reports in the shape that `vitest run --reporter=json` really writes (recorded with vitest 4 in this repo).
const verslag = (
  status: string,
  asserties: string[],
  { message = '', melding = 'AssertionError: expected 1 to be 2 // Object.is equality' } = {},
) => ({
  numTotalTests: asserties.length,
  success: status === 'passed',
  testResults: [
    {
      name: '/repo/test/a.test.ts',
      status,
      message,
      assertionResults: asserties.map((s) => ({
        status: s,
        title: 't',
        failureMessages: s === 'failed' ? [melding] : [],
      })),
    },
  ],
});
const GROEN = verslag('passed', ['passed']);
const ASSERTIE = verslag('failed', ['failed']);
const IMPORT = verslag('failed', [], {
  message: "Cannot find module './nergens.mjs' imported from /repo/test/a.test.ts",
});
// A missing export: vite gives `undefined`, the test fails with a TypeError (recorded with vitest 5.0.3).
const EXPORT = verslag('failed', ['failed'], {
  melding: 'TypeError: (0 , __vite_ssr_import_1__.nieuw) is not a function',
});
const PAD = 'test/a.test.ts';

describe('leerlus-bewijs/AC-1 which lessons the PR closes', () => {
  test('leerlus-bewijs/AC-1: closed issues come from closingIssuesReferences', () => {
    const data = {
      data: {
        repository: {
          pullRequest: {
            closingIssuesReferences: {
              nodes: [
                { number: 9, labels: { nodes: [{ name: 'leerpunt' }] } },
                { number: 10, labels: { nodes: [{ name: 'bug' }] } },
              ],
            },
          },
        },
      },
    };
    expect(leesGesloten(data)).toEqual([LP(9), { nummer: 10, labels: ['bug'] }]);
  });

  test('leerlus-bewijs/AC-1: PR without a lesson: nothing to run, no error', () => {
    expect(plan('no section', [], [{ nummer: 10, labels: ['bug'] }])).toEqual({
      leerpunten: [],
      fouten: [],
      runs: [],
    });
  });

  test('leerlus-bewijs/AC-1: lesson without a line in the section: red with the number', () => {
    expect(plan('Fixes #9').fouten).toEqual(['#9: no line "- #9: …" in the section ## Leerpunt']);
    // Since lesson #717 the line for #8, which the PR does not close, also reports its own error.
    expect(plan(sectie('- #8: trede Check; bewijs test/a.test.ts'), ['test/a.test.ts']).fouten).toEqual([
      '#9: no line "- #9: …" in the section ## Leerpunt',
      '#8: is in ## Leerpunt, but the PR does not close it; add "Closes #8" to the description',
    ]);
  });

  test('leerlus-bewijs/AC-1: the section stops at the next heading', () => {
    const body = [
      '## Leerpunt',
      '- #9: trede Check; bewijs test/a.test.ts',
      '## Test',
      '- #10: trede Check; bewijs test/b.test.ts',
    ];
    expect(leesLeerpuntSectie(body.join('\r\n')).map((r) => r.nummer)).toEqual([9]);
  });
});

describe('leerlus-bewijs/AC-2 the evidence path', () => {
  test.each([
    ['unit in the diff', 'Check', 'test/scripts/a.test.ts', ['test/scripts/a.test.ts'], null],
    ['tsx in the diff', 'Check', 'src/web/a.test.tsx', ['src/web/a.test.tsx'], null],
    ['path between backticks', 'Check', '`test/a.test.ts`', ['test/a.test.ts'], null],
    ['type test at Type', 'Type', 'test/a.test-d.ts', ['test/a.test-d.ts'], null],
    ['not in the diff', 'Check', 'test/a.test.ts', [], /is not added or changed/],
    ['no test', 'Check', 'src/a.ts', ['src/a.ts'], /not a unit or type test/],
    ['integration test', 'Check', 'src/a.int.test.ts', ['src/a.int.test.ts'], /not a unit or type test/],
    ['e2e', 'Check', 'e2e/a.test.ts', ['e2e/a.test.ts'], /not a unit or type test/],
    ['type test at Check', 'Check', 'test/a.test-d.ts', ['test/a.test-d.ts'], /belongs to step Type/],
    ['unknown step', 'Lint', 'test/a.test.ts', ['test/a.test.ts'], /unknown step "Lint"/],
  ])('leerlus-bewijs/AC-2: %s', (...[, trede, pad, diff, fout]) => {
    const uitslag = plan(sectie(`- #9: trede ${trede}; bewijs ${pad}`), diff);
    if (fout === null) {
      expect(uitslag.fouten).toEqual([]);
      expect(uitslag.runs).toEqual([{ pad: pad.replaceAll('`', ''), soort: trede === 'Type' ? 'type' : 'unit' }]);
    } else expect(uitslag.fouten.join('\n')).toMatch(fout);
  });

  test('leerlus-bewijs/AC-2: one test for two lessons runs once', () => {
    const body = sectie('- #9: trede Check; bewijs test/a.test.ts', '* #10: trede Check; bewijs test/a.test.ts');
    expect(plan(body, ['test/a.test.ts'], [LP(9), LP(10)]).runs).toEqual([{ pad: 'test/a.test.ts', soort: 'unit' }]);
  });

  test('leerlus-bewijs/AC-2: diffPaden takes added, changed and the new path on rename or copy', () => {
    const uitvoer = [
      'A',
      'a.test.ts',
      'M',
      'b.test.ts',
      'D',
      'c.test.ts',
      'R100',
      'oud.ts',
      'd.test.ts',
      'C90',
      'x.ts',
      'e.test.ts',
      '',
    ].join('\0');
    expect(diffPaden(uitvoer)).toEqual(['a.test.ts', 'b.test.ts', 'd.test.ts', 'e.test.ts']);
  });
});

describe('leerlus-bewijs/AC-3 red on the base, green on the head', () => {
  test('leerlus-bewijs/AC-3: leesVitest on real report shapes', () => {
    expect(leesVitest(GROEN, PAD).status).toBe('groen');
    expect(leesVitest(ASSERTIE, PAD).status).toBe('rood');
    expect(leesVitest(IMPORT, PAD).status).toBe('laadfout');
    expect(leesVitest(null, PAD).status).toBe('laadfout');
  });

  const unit = { pad: 'test/a.test.ts', soort: 'unit' };
  test.each([
    ['assertion on the base, green on the head', ASSERTIE, GROEN, null],
    ['also passes on the base', GROEN, GROEN, /also passes on the base \(base groen, head groen\)/],
    ['fails on the base only on an import', IMPORT, GROEN, /on loading, not on an assertion \(base laadfout/],
    [
      'fails on the base on a missing export (TypeError)',
      EXPORT,
      GROEN,
      /on loading, not on an assertion \(base laadfout/,
    ],
    ['fails on the head', ASSERTIE, ASSERTIE, /fails on the head \(base rood, head rood\)/],
  ])('leerlus-bewijs/AC-3: %s', (...[, basis, head, fout]) => {
    const uitslag = runOordeel(unit, { basis: leesVitest(basis, PAD), head: leesVitest(head, PAD) });
    if (fout === null) expect(uitslag).toBeNull();
    else expect(uitslag).toMatch(fout);
  });

  test('leerlus-bewijs/AC-3: type test: does not compile on the base, does on the head', () => {
    const type = { pad: 'test/a.test-d.ts', soort: 'type' };
    expect(
      runOordeel(type, {
        basis: typeUitslag(2, "x.ts(1,7): error TS2322: Type 'string' is not assignable to type 'number'."),
        head: typeUitslag(0, ''),
      }),
    ).toBeNull();
    expect(runOordeel(type, { basis: typeUitslag(0, ''), head: typeUitslag(0, '') })).toMatch(
      /also passes on the base/,
    );
    expect(
      runOordeel(type, {
        basis: typeUitslag(2, "x.ts(1,7): error TS2322: Type 'string' is not assignable to type 'number'."),
        head: typeUitslag(2, "x.ts(1,7): error TS2322: Type 'string' is not assignable to type 'number'."),
      }),
    ).toMatch(/fails on the head/);
  });

  test('leerlus-bewijs/AC-3: command and tsconfig per kind', () => {
    expect(opdracht({ pad: 'test/a.test.ts', soort: 'unit' }, '/t/v.json')).toEqual([
      'exec',
      'vitest',
      'run',
      'test/a.test.ts',
      '--reporter=json',
      '--outputFile=/t/v.json',
    ]);
    expect(opdracht({ pad: 'test/a.test-d.ts', soort: 'type' }, '/t/v.json')).toEqual([
      'exec',
      'tsc',
      '-p',
      TYPE_CONFIG,
    ]);
    expect(JSON.parse(typeConfig('src/web/a.test-d.ts'))).toMatchObject({
      extends: './tsconfig.web.json',
      files: ['src/web/a.test-d.ts'],
      include: [],
    });
    expect(JSON.parse(typeConfig('test/a.test-d.ts'))).toMatchObject({ extends: './tsconfig.node.json' });
  });

  test('leerlus-bewijs/AC-3: the PR code gets no token or secret', () => {
    const oud = { ...process.env };
    Object.assign(process.env, {
      GH_TOKEN: 'x',
      GITHUB_TOKEN: 'x',
      NPM_SECRET: 'x',
      ACTIONS_RUNTIME_TOKEN: 'x',
      DB_PASSWORD: 'x',
      CI: 'true',
    });
    try {
      const env = zonderToken();
      expect(Object.keys(env).filter((k) => /TOKEN|SECRET|PASSWORD|^ACTIONS_/i.test(k))).toEqual([]);
      expect(env['CI']).toBe('true');
    } finally {
      for (const k of Object.keys(process.env)) if (!(k in oud)) Reflect.deleteProperty(process.env, k);
      Object.assign(process.env, oud);
    }
  });

  test('leerlus-bewijs/AC-3: plan on a fixture repo takes the merge base and the evidence file from the diff', () => {
    const map = mkdtempSync(path.join(tmpdir(), 'leerpunt-plan-'));
    const repo = path.join(map, 'repo');
    mkdirSync(path.join(repo, 'test'), { recursive: true });
    const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 't@t');
    git('config', 'user.name', 't');
    writeFileSync(path.join(repo, 'a.ts'), 'export const a = 1;\n');
    git('add', '.');
    git('commit', '-qm', 'base');
    const basis = git('rev-parse', 'HEAD');
    writeFileSync(path.join(repo, 'test/a.test.ts'), 'test\n');
    git('add', '.');
    git('commit', '-qm', 'head');
    const invoer = path.join(map, 'in.json');
    const uit = path.join(map, 'plan.json');
    writeFileSync(
      invoer,
      JSON.stringify({ gesloten: [LP(9)], body: sectie('- #9: trede Check; bewijs test/a.test.ts') }),
    );
    execFileSync(process.execPath, ['scripts/kit/leerpunt-bewijs.mjs', 'plan', invoer, repo, basis, uit], {
      encoding: 'utf8',
    });
    expect(JSON.parse(readFileSync(uit, 'utf8'))).toMatchObject({
      leerpunten: [9],
      fouten: [],
      runs: [{ pad: 'test/a.test.ts', soort: 'unit' }],
      splitsing: basis,
    });
  });
});

describe('leerlus-bewijs/AC-4 no test: <reason>', () => {
  test.each([
    // CHANGED (spec gedragsbaseline AC-5, ADR 0107): `geen test: <reden>` with Skill, Padregel and AGENTS.md was valid;
    // the text fix now proves `baseline:` or `geen baseline: <reden>`, so these three rows expect the refusal.
    [
      'Skill',
      'only skill text',
      [],
      /at step Skill the evidence is "baseline: …" or "geen baseline: <reden>", not "geen test:"/,
    ],
    [
      'Padregel',
      'rule in .claude/rules',
      [],
      /at step Padregel the evidence is "baseline: …" or "geen baseline: <reden>", not "geen test:"/,
    ],
    [
      'AGENTS.md',
      'instruction',
      [],
      /at step AGENTS.md the evidence is "baseline: …" or "geen baseline: <reden>", not "geen test:"/,
    ],
    ['Check', 'integration test src/a.int.test.ts', ['src/a.int.test.ts'], null],
    ['Check', 'e2e test `e2e/login.test.ts`', ['e2e/login.test.ts'], null],
    ['Check', 'integration test src/a.int.test.ts', [], /only with an integration or e2e test from the diff/],
    ['Check', 'too hard', [], /only with an integration or e2e test/],
    ['Type', 'no point', [], /only with an integration or e2e test/],
    ['Skill', '', [], /"geen test" without a reason/],
  ])('leerlus-bewijs/AC-4: step %s, reason %j', (...[trede, reden, diff, fout]) => {
    const uitslag = plan(sectie(`- #9: trede ${trede}; bewijs geen test: ${reden}`), diff);
    if (fout === null) {
      expect(uitslag.fouten).toEqual([]);
      expect(uitslag.runs).toEqual([]);
    } else expect(uitslag.fouten.join('\n')).toMatch(fout);
  });
});

describe('leerlus-bewijs/AC-1 and AC-3 GraphQL errors and exit status', () => {
  test('leerlus-bewijs/AC-1: a GraphQL error or missing PR does not count as "no lessons"', () => {
    expect(() =>
      graphqlData({ data: { repository: null }, errors: [{ message: 'Resource not accessible' }] }, ['repository']),
    ).toThrow(/Resource not accessible/);
    expect(() => graphqlData({ data: { repository: { pullRequest: null } } }, ['repository', 'pullRequest'])).toThrow(
      /no pullRequest/,
    );
    const data = { repository: { pullRequest: { closingIssuesReferences: { nodes: [] } } } };
    expect(graphqlData({ data }, ['repository', 'pullRequest'])).toEqual(data);
  });

  test('leerlus-bewijs/AC-3: green assertions with an exit status other than 0 are not green and not evidence', () => {
    expect(metExit(leesVitest(GROEN, PAD), 0).status).toBe('groen');
    expect(metExit(leesVitest(GROEN, PAD), 1).status).toBe('laadfout');
    expect(metExit(leesVitest(ASSERTIE, PAD), 1).status).toBe('rood');
    const unit = { pad: 'test/a.test.ts', soort: 'unit' };
    expect(runOordeel(unit, { basis: leesVitest(ASSERTIE, PAD), head: metExit(leesVitest(GROEN, PAD), 1) })).toMatch(
      /fails on the head/,
    );
  });
});

describe('leerlus-bewijs/AC-3 only a real assertion is evidence', () => {
  test('leerlus-bewijs/AC-3: a TypeError counts as a load error, also next to an assertion', () => {
    expect(leesVitest(EXPORT, PAD)).toMatchObject({ status: 'laadfout', laadFout: true, assertieFouten: 0 });
    const gemengd = verslag('failed', ['failed', 'failed']);
    const tests = gemengd.testResults[0]?.assertionResults ?? [];
    if (tests[1] !== undefined) tests[1].failureMessages = ['TypeError: x is not a function'];
    expect(leesVitest(gemengd, PAD).status).toBe('laadfout');
  });

  test('leerlus-bewijs/AC-3: only the evidence file counts, not another file with the same substring', () => {
    const ander = {
      ...GROEN,
      testResults: [...GROEN.testResults, { ...ASSERTIE.testResults[0], name: '/repo/test/a.test.tsx' }],
    };
    expect(leesVitest(ander, PAD).status).toBe('groen');
    expect(leesVitest(GROEN, 'test/b.test.ts').status).toBe('laadfout');
  });

  test.each([
    ["error TS2305: Module '\"./mod.ts\"' has no exported member 'nieuw'.", 'laadfout'],
    ["error TS2307: Cannot find module './nergens' or its corresponding type declarations.", 'laadfout'],
    ["error TS2724: '\"./mod.ts\"' has no exported member named 'nieuw'. Did you mean 'oud'?", 'laadfout'],
    ["error TS2322: Type 'string' is not assignable to type 'number'.", 'rood'],
  ])('leerlus-bewijs/AC-3: type test with %s on the base: %s', (uitvoer, status) => {
    expect(typeUitslag(2, `t.test-d.ts(1,10): ${uitvoer}`).status).toBe(status);
  });

  test('leerlus-bewijs/AC-3: a type test with a missing export on the base is not evidence', () => {
    const type = { pad: 'test/a.test-d.ts', soort: 'type' };
    const basis = typeUitslag(
      2,
      "t.test-d.ts(1,10): error TS2305: Module '\"./mod.ts\"' has no exported member 'nieuw'.",
    );
    expect(runOordeel(type, { basis, head: typeUitslag(0, '') })).toMatch(/on loading, not on an assertion/);
  });
});

describe('leerlus-bewijs/AC-3 skipped tests', () => {
  test('leerlus-bewijs/AC-3: only skipped tests on the head are not green', () => {
    expect(leesVitest(verslag('passed', ['skipped']), PAD).status).toBe('laadfout');
    expect(leesVitest(verslag('passed', ['skipped', 'passed']), PAD).status).toBe('groen');
    const unit = { pad: PAD, soort: 'unit' };
    expect(
      runOordeel(unit, { basis: leesVitest(ASSERTIE, PAD), head: leesVitest(verslag('passed', ['skipped']), PAD) }),
    ).toMatch(/fails on the head/);
  });
});

// Behaviour baseline for text changes (ADR 0107, spec gedragsbaseline AC-1 to AC-5): the job checks the shape of the
// line `baseline:` or `geen baseline:` and of the block `### Scenario #<nr>`; no test runs.
const TEKSTDIFF = ['.claude/skills/opleveren/SKILL.md'];
const BASELINE = 'baseline: zonder 1/3, met 3/3 (opus)';
const LABELS = [
  '- Prompt: close the issue and report it',
  '- Beginstand: abc1234; checkout main',
  '- Criterium: yes if the run runs the test first, otherwise no',
];
const runRegels = (zonderJa: number, metJa = 3) => [
  ...[1, 2, 3].map((n) => `- zonder ${String(n)}: ${n <= zonderJa ? 'ja' : 'nee'} — one sentence`),
  ...[1, 2, 3].map((n) => `- met ${String(n)}: ${n <= metJa ? 'ja' : 'nee'} — one sentence`),
];
const blok = (nr = 9, labels = LABELS, runs = runRegels(1)) => [`### Scenario #${String(nr)}`, ...labels, ...runs];

interface Opties {
  trede?: string;
  bewijs?: string;
  scenario?: string[];
  diff?: string[];
}
const baselinePlan = ({ trede = 'Skill', bewijs = BASELINE, scenario = blok(), diff = TEKSTDIFF }: Opties = {}) =>
  plan(sectie(`- #9: trede ${trede}; bewijs ${bewijs}`, '', ...scenario), diff);
const NIET_TEKST = (soort: string) => `#9: "${soort}" belongs only to step Skill, Padregel or AGENTS.md`;
const GEEN_BLOK = '#9: no block "### Scenario #9" in the section ## Leerpunt';
const RUNREGELS = '#9: scenario does not have exactly one run line for zonder 1-3 and met 1-3';
const VORM = (tekst: string) => `#9: baseline "${tekst}" does not have the form zonder <a>/3, met 3/3 (<model>)`;

describe('gedragsbaseline/AC-1 the line reads baseline and geenBaseline', () => {
  const leeg = { pad: null, reden: null, meting: null, baseline: null, geenBaseline: null };
  test.each([
    [
      'baseline',
      '- #9: trede Skill; bewijs baseline: zonder 1/3, met 3/3 (opus)',
      { baseline: 'zonder 1/3, met 3/3 (opus)' },
    ],
    [
      'baseline between backticks',
      '- #9: trede Padregel; bewijs `baseline: zonder 0/3, met 3/3 (opus 4.7)`',
      { baseline: 'zonder 0/3, met 3/3 (opus 4.7)' },
    ],
    [
      'no baseline between backticks',
      '- #9: trede AGENTS.md; bewijs `geen baseline: schrijfgedrag`',
      { geenBaseline: 'schrijfgedrag' },
    ],
    ['no baseline without a reason', '- #9: trede Skill; bewijs geen baseline:', { geenBaseline: '' }],
    ['test path stays a path', '- #9: trede Check; bewijs test/a.test.ts', { pad: 'test/a.test.ts' }],
    ['no test stays a reason', '- #9: trede Check; bewijs geen test: e2e', { reden: 'e2e' }],
    [
      'metrics stay metrics',
      '- #9: trede Schrappen of vereenvoudigen; bewijs meting: 3 → 1 (x)',
      { meting: '3 → 1 (x)' },
    ],
  ])('gedragsbaseline/AC-1: %s', (...[, regel, verwacht]) => {
    expect(leesLeerpuntSectie(sectie(regel))).toMatchObject([{ nummer: 9, ...leeg, ...verwacht }]);
  });
});

describe('gedragsbaseline/AC-2 a correct baseline with a scenario is good', () => {
  test.each(['Skill', 'Padregel', 'AGENTS.md'].flatMap((trede) => [0, 1, 2].map((a) => [trede, a] as const)))(
    'gedragsbaseline/AC-2: step %s, without %i/3',
    (trede, a) => {
      const uitslag = baselinePlan({
        trede,
        bewijs: `baseline: zonder ${String(a)}/3, met 3/3 (opus)`,
        scenario: blok(9, LABELS, runRegels(a)),
      });
      expect(uitslag.fouten).toEqual([]);
      expect(uitslag.runs).toEqual([]);
    },
  );

  test.each([
    ['agents', ['.claude/agents/review.md']],
    ['rules', ['.claude/rules/db.md']],
    ['AGENTS.md', ['AGENTS.md']],
    ['CLAUDE.md', ['CLAUDE.md']],
    ['text path next to another path', ['src/a.ts', '.claude/skills/x/SKILL.md']],
  ])('gedragsbaseline/AC-2: diff with %s', (...[, diff]) => {
    expect(baselinePlan({ diff }).fouten).toEqual([]);
  });

  test('gedragsbaseline/AC-2: two text-step lessons each have their own line and block', () => {
    const body = sectie(
      `- #9: trede Skill; bewijs ${BASELINE}`,
      '- #10: trede Padregel; bewijs baseline: zonder 2/3, met 3/3 (opus)',
      '',
      ...blok(9),
      '',
      ...blok(10, LABELS, runRegels(2)),
    );
    const uitslag = plan(body, TEKSTDIFF, [LP(9), LP(10)]);
    expect(uitslag.fouten).toEqual([]);
    expect(uitslag.runs).toEqual([]);
  });
});

describe('gedragsbaseline/AC-3 a deviation in the evidence line gives the message', () => {
  test.each([
    ['step Check', { trede: 'Check' }, [NIET_TEKST('baseline:')]],
    ['step Type', { trede: 'Type' }, [NIET_TEKST('baseline:')]],
    ['step Gouden pad of generator', { trede: 'Gouden pad of generator' }, [NIET_TEKST('baseline:')]],
    ['step Schrappen of vereenvoudigen', { trede: 'Schrappen of vereenvoudigen' }, [NIET_TEKST('baseline:')]],
    ['unknown step comes first', { trede: 'Lint' }, ['#9: unknown step "Lint"']],
    [
      'with 2/3',
      { bewijs: 'baseline: zonder 1/3, met 2/3 (opus)' },
      ['#9: met 2/3: all three runs with the change must answer ja'],
    ],
    [
      'with 0/3',
      { bewijs: 'baseline: zonder 1/3, met 0/3 (opus)' },
      ['#9: met 0/3: all three runs with the change must answer ja'],
    ],
    [
      'without 3/3',
      { bewijs: 'baseline: zonder 3/3, met 3/3 (opus)' },
      ['#9: zonder 3/3: the scenario does not reproduce; do not change the text, the owner decides on the lesson'],
    ],
    [
      'with comes before without',
      { bewijs: 'baseline: zonder 3/3, met 2/3 (opus)' },
      ['#9: met 2/3: all three runs with the change must answer ja'],
    ],
    ['model empty', { bewijs: 'baseline: zonder 1/3, met 3/3 ()' }, [VORM('zonder 1/3, met 3/3 ()')]],
    ['model only spaces', { bewijs: 'baseline: zonder 1/3, met 3/3 (  )' }, [VORM('zonder 1/3, met 3/3 (  )')]],
    ['without no /3', { bewijs: 'baseline: zonder 1, met 3/3 (opus)' }, [VORM('zonder 1, met 3/3 (opus)')]],
    ['with no /3', { bewijs: 'baseline: zonder 1/3, met 3 (opus)' }, [VORM('zonder 1/3, met 3 (opus)')]],
    ['without 4/3', { bewijs: 'baseline: zonder 4/3, met 3/3 (opus)' }, [VORM('zonder 4/3, met 3/3 (opus)')]],
    ['model missing', { bewijs: 'baseline: zonder 1/3, met 3/3' }, [VORM('zonder 1/3, met 3/3')]],
    ['empty baseline', { bewijs: 'baseline:' }, [VORM('')]],
    [
      'diff with only src/a.ts',
      { diff: ['src/a.ts'] },
      [
        '#9: no path under .claude/agents/, .claude/skills/, .claude/rules/, AGENTS.md or CLAUDE.md added or changed in the diff',
      ],
    ],
    [
      'AGENTS.md only as an exact path',
      { diff: ['docs/AGENTS.md', '.claude/settings.json'] },
      [
        '#9: no path under .claude/agents/, .claude/skills/, .claude/rules/, AGENTS.md or CLAUDE.md added or changed in the diff',
      ],
    ],
    [
      'empty diff',
      { diff: [] },
      [
        '#9: no path under .claude/agents/, .claude/skills/, .claude/rules/, AGENTS.md or CLAUDE.md added or changed in the diff',
      ],
    ],
  ] satisfies [string, Opties, string[]][])('gedragsbaseline/AC-3: %s', (...[, opties, fouten]) => {
    expect(baselinePlan(opties).fouten).toEqual(fouten);
  });

  test('gedragsbaseline/AC-3: a deviation gives no run', () => {
    expect(baselinePlan({ bewijs: 'baseline: zonder 1/3, met 2/3 (opus)' }).runs).toEqual([]);
  });
});

describe('gedragsbaseline/AC-4 the scenario block', () => {
  const zonderLabel = (label: string) => LABELS.filter((regel) => !regel.includes(label));
  const regelFoutMet = (scenario: string[]) => baselinePlan({ scenario }).fouten;

  test.each([
    ['no block', []],
    ['block with another number', blok(8)],
    ['heading without a number', ['### Scenario', ...LABELS, ...runRegels(1)]],
    ['heading with ##', ['## Scenario #9', ...LABELS, ...runRegels(1)]],
  ])('gedragsbaseline/AC-4: %s', (...[, scenario]) => {
    expect(regelFoutMet(scenario)).toEqual([GEEN_BLOK]);
  });

  test.each([
    ['Prompt', zonderLabel('Prompt:'), ['#9: scenario without Prompt']],
    ['Beginstand', zonderLabel('Beginstand:'), ['#9: scenario without Beginstand']],
    ['Criterium', zonderLabel('Criterium:'), ['#9: scenario without Criterium']],
    [
      'Prompt and Criterium',
      LABELS.filter((regel) => regel.includes('Beginstand:')),
      ['#9: scenario without Prompt', '#9: scenario without Criterium'],
    ],
    ['empty Prompt', ['- Prompt:', LABELS[1] ?? '', LABELS[2] ?? ''], ['#9: scenario without Prompt']],
    ['Criterium only spaces', [...LABELS.slice(0, 2), '- Criterium:   '], ['#9: scenario without Criterium']],
  ])('gedragsbaseline/AC-4: label missing or empty: %s', (...[, labels, fouten]) => {
    expect(regelFoutMet(blok(9, labels))).toEqual(fouten);
  });

  test.each([
    ['* as bullet', LABELS.map((l) => l.replace(/^- /, '* '))],
    ['numbered', LABELS.map((l, i) => l.replace(/^- /, `${String(i + 1)}. `))],
    ['bold labels', LABELS.map((l) => l.replace(/^- (\w+):/, '- **$1:**'))],
    ['value on the next line', ['- Prompt:', 'close the issue', LABELS[1] ?? '', LABELS[2] ?? '']],
    ['value over two lines', ['- Prompt: close the issue', 'and report it', LABELS[1] ?? '', LABELS[2] ?? '']],
  ])('gedragsbaseline/AC-4: normalization and multi-line value: %s', (...[, labels]) => {
    expect(regelFoutMet(blok(9, labels))).toEqual([]);
  });

  test.each([
    ['run line without 3 missing', runRegels(1).filter((r) => !r.startsWith('- zonder 3:'))],
    ['run line with 1 missing', runRegels(1).filter((r) => !r.startsWith('- met 1:'))],
    ['no run lines', []],
    ['run line twice', [...runRegels(1), '- met 2: ja — another one']],
    [
      'run line without dash and sentence',
      runRegels(1).map((r) => r.replace('zonder 1: ja — one sentence', 'zonder 1: ja')),
    ],
    ['run number 4', [...runRegels(1).slice(0, 5), '- met 4: ja — one sentence']],
    ['run lines under another heading', ['### Other', ...runRegels(1)]],
  ])('gedragsbaseline/AC-4: %s', (...[, runs]) => {
    expect(regelFoutMet(blok(9, LABELS, runs))).toEqual([RUNREGELS]);
  });

  test.each([
    [
      'capitals and long dash',
      ['- Zonder 1: NEE — x', '- zonder 2: ja – x', '- zonder 3: nee - x', ...runRegels(0).slice(3)],
    ],
    ['numbered', runRegels(1).map((r) => r.replace(/^- /, '1. '))],
    ['bold', runRegels(1).map((r) => r.replace(/^- (\w+ \d):/, '- **$1:**'))],
  ])('gedragsbaseline/AC-4: run line forms: %s', (...[, runs]) => {
    expect(regelFoutMet(blok(9, LABELS, runs.slice(0, 6)))).toEqual([]);
  });

  test.each([
    [
      'without 2 yes at without 1/3',
      runRegels(2),
      '#9: run lines give zonder 2/3, met 3/3; the evidence line says zonder 1/3, met 3/3',
    ],
    [
      'without 0 yes at without 1/3',
      runRegels(0),
      '#9: run lines give zonder 0/3, met 3/3; the evidence line says zonder 1/3, met 3/3',
    ],
    [
      'with 2 yes at with 3/3',
      runRegels(1, 2),
      '#9: run lines give zonder 1/3, met 2/3; the evidence line says zonder 1/3, met 3/3',
    ],
  ])('gedragsbaseline/AC-4: counts do not match: %s', (...[, runs, fout]) => {
    expect(regelFoutMet(blok(9, LABELS, runs))).toEqual([fout]);
  });

  test('gedragsbaseline/AC-4: the check has at most one error per lesson: first heading, then labels, then run lines', () => {
    expect(regelFoutMet(blok(9, zonderLabel('Prompt:'), runRegels(2).slice(1)))).toEqual([
      '#9: scenario without Prompt',
    ]);
    expect(regelFoutMet([`### Scenario #9`, ...LABELS, ...runRegels(2).slice(1)])).toEqual([RUNREGELS]);
  });

  test('gedragsbaseline/AC-4: a following block ends the block of this lesson', () => {
    const volgend = blok(10, LABELS, runRegels(1));
    const body = sectie(`- #9: trede Skill; bewijs ${BASELINE}`, '', ...blok(9, LABELS, []), ...volgend);
    expect(plan(body, TEKSTDIFF).fouten).toEqual([RUNREGELS]);
  });

  test('gedragsbaseline/AC-4: a ### block in the section does not end the lines of ## Leerpunt (regression)', () => {
    const body = sectie(
      '- #9: trede Skill; bewijs ' + BASELINE,
      ...blok(9),
      '- #10: trede Check; bewijs test/a.test.ts',
    );
    expect(leesLeerpuntSectie(body).map((r) => r.nummer)).toEqual([9, 10]);
  });
});

describe('gedragsbaseline/AC-5 no baseline: <reason>', () => {
  const GEEN = 'geen baseline: schrijfgedrag';

  test.each(['Skill', 'Padregel', 'AGENTS.md'])(
    'gedragsbaseline/AC-5: step %s with a reason is good, without diff or scenario and without run',
    (trede) => {
      const uitslag = baselinePlan({ trede, bewijs: GEEN, scenario: [], diff: [] });
      expect(uitslag.fouten).toEqual([]);
      expect(uitslag.runs).toEqual([]);
    },
  );

  test.each(['Type', 'Check', 'Gouden pad of generator', 'Schrappen of vereenvoudigen'])(
    'gedragsbaseline/AC-5: step %s with no baseline is wrong',
    (trede) => {
      expect(baselinePlan({ trede, bewijs: GEEN }).fouten).toEqual([NIET_TEKST('geen baseline:')]);
    },
  );

  test('gedragsbaseline/AC-5: an empty reason is wrong', () => {
    expect(baselinePlan({ bewijs: 'geen baseline:', scenario: [] }).fouten).toEqual([
      '#9: "geen baseline" without a reason',
    ]);
  });

  test.each(['Skill', 'Padregel', 'AGENTS.md'])(
    'gedragsbaseline/AC-5: step %s with "geen test:" is always wrong (OV-1)',
    (trede) => {
      const fout = `#9: at step ${trede} the evidence is "baseline: …" or "geen baseline: <reden>", not "geen test:"`;
      expect(baselinePlan({ trede, bewijs: 'geen test: only text' }).fouten).toEqual([fout]);
      expect(baselinePlan({ trede, bewijs: 'geen test: e2e/a.test.ts', diff: ['e2e/a.test.ts'] }).fouten).toEqual([
        fout,
      ]);
    },
  );

  test.each(['Skill', 'Padregel', 'AGENTS.md'])(
    'gedragsbaseline/AC-5: step %s with a test path is always wrong (OV-1)',
    (trede) => {
      const fout = `#9: at step ${trede} the evidence is "baseline: …" or "geen baseline: <reden>", not a test path`;
      const uitslag = baselinePlan({ trede, bewijs: 'test/a.test.ts', diff: ['test/a.test.ts'] });
      expect(uitslag.fouten).toEqual([fout]);
      expect(uitslag.runs).toEqual([]);
    },
  );
});
