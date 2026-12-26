import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import * as bilingual from '../../rails/hooks/lib/bilingual.mjs';
import * as gates from '../../scripts/kit/gates.mjs';
import * as leerpunt from '../../scripts/kit/leerpunt.mjs';
import { draaiRulesetScript, lijst, obj, requiredChecks, ruimGhStubOp } from '../scripts/helpers/gh-stub.ts';
import { expectAbsent } from '../support/absence.ts';

// The CI job `leerpunt-bewijs` is removed (spec leerpunt-bewijs-weg; owner decision 2026-12-22).
const ROOT = path.resolve(import.meta.dirname, '../..');
const lees = (rel: string): string => readFileSync(path.join(ROOT, rel), 'utf8');
const bestaat = (rel: string): boolean => existsSync(path.join(ROOT, rel));

const NEGEN = [
  'gate:fast',
  'gate:slow',
  'secrets',
  'image',
  'check:new-resource',
  'check-core',
  'codeql (javascript-typescript)',
  'codeql (actions)',
  'osv-scanner',
];

afterAll(ruimGhStubOp);

describe('leerpunt-bewijs-weg/AC-1: the job and its files', () => {
  test('leerpunt-bewijs-weg/AC-1 the workflow, the script and its three test files no longer exist', () => {
    const verwijderd = [
      '.github/workflows/leerpunt-bewijs.yml',
      'scripts/kit/leerpunt-bewijs.mjs',
      'test/scripts/leerpunt-bewijs.test.ts',
      'test/scripts/leerpunt-koppeling.test.ts',
      'test/scripts/leerpunt-laadfout.test.ts',
    ];
    expect(bestaat('.github/workflows/leerpunt.yml')).toBe(true);
    expect(verwijderd.filter(bestaat)).toStrictEqual([]);
  });

  test('leerpunt-bewijs-weg/AC-1 no workflow has a job leerpunt-bewijs', () => {
    const workflows = readdirSync(path.join(ROOT, '.github/workflows'));
    expect(workflows).toContain('leerpunt.yml');
    const metJob = workflows.filter((naam) =>
      /^(?: {2}leerpunt-bewijs:| {4}name: ['"]?leerpunt-bewijs['"]?)\s*$/m.test(lees(`.github/workflows/${naam}`)),
    );
    expect(metJob).toStrictEqual([]);
  });
});

function uitRuleset(): string[] {
  const regels = lijst(obj(draaiRulesetScript(['eigenaar/app']).payload)['rules']).map(obj);
  const regel = obj(regels.find((kandidaat) => kandidaat['type'] === 'required_status_checks'));
  return lijst(obj(regel['parameters'])['required_status_checks']).map((check) => String(obj(check)['context']));
}

function uitPlaybook(): string[] {
  const sectie =
    lees('docs/operations/template-app.md').split('**Ruleset on `main` (owner step).**')[1]?.split('\n\n')[0] ?? '';
  const namen = /\((`[^`]+`(?:,\s*`[^`]+`)*), all from GitHub Actions\)/.exec(sectie)?.[1] ?? '';
  return [...namen.matchAll(/`([^`]+)`/g)].map(([, naam = '']) => naam);
}

describe('leerpunt-bewijs-weg/AC-2: nine required checks in all four lists', () => {
  test.each([
    ['requiredChecks in decisions.json', requiredChecks],
    ['vereisteChecks in gates.mjs', () => gates.vereisteChecks.map((rij) => rij.check)],
    ['the payload of github-ruleset.sh', uitRuleset],
    ['the ruleset list in docs/operations/template-app.md', uitPlaybook],
  ] as const)('leerpunt-bewijs-weg/AC-2 %s holds exactly the nine checks', (_naam, namen) => {
    expect(namen().toSorted()).toStrictEqual(NEGEN.toSorted());
  });
});

describe('leerpunt-bewijs-weg/AC-3: scripts/kit/leerpunt.mjs', () => {
  test('leerpunt-bewijs-weg/AC-3 the exports of the evidence job are gone', () => {
    const weg = [
      'bewijsPlan',
      'regelFout',
      'scenarioFout',
      'soortBewijs',
      'plekVan',
      'leesVitest',
      'metExit',
      'runOordeel',
      'typeUitslag',
      'TYPE_LAADFOUT',
      'TEKSTTREDEN',
      'TEKSTPADEN',
    ];
    const namen = Object.keys(leerpunt);
    expect(namen).toEqual(expect.arrayContaining(['leesLeerpuntSectie', 'graphqlData', 'lijst', 'veld']));
    expect(weg.filter((naam) => namen.includes(naam))).toStrictEqual([]);
  });

  test('leerpunt-bewijs-weg/AC-3 leesLeerpuntSectie returns per line only the number', () => {
    const body = [
      '## Lesson',
      '- #9: step Check; evidence test/a.test.ts',
      '- #10: trede Type; bewijs geen test: reden',
    ].join('\n');
    expect(leerpunt.leesLeerpuntSectie(body)).toStrictEqual([{ nummer: 9 }, { nummer: 10 }]);
  });
});

/** The lesson step of the skill `deliver`, up to the next heading. */
// CHANGED (deliver/AC-9, R-TEST-02): the lesson step is the file lessons.md of `deliver`, without a number.
function stap8(): string {
  return (
    lees('.claude/skills/deliver/lessons.md')
      .split(/^(?=Lesson \(ADR 0059\))/m)[1]
      ?.split(/^## /m)[0] ?? ''
  );
}

const rWork13 = (): string =>
  lees('docs/framework.md')
    .split('\n')
    .find((regel) => regel.startsWith('- **R-WORK-13**')) ?? '';

describe('leerpunt-bewijs-weg/AC-5: the docs no longer name the job', () => {
  test.each([
    ['R-WORK-13', rWork13, ['## Leerpunt', 'baseline:', '0078', '0107']],
    // CHANGED (spec retro, AC-14, R-TEST-02): `evidence <test path>` left step 8; the PR template keeps it (below).
    ['the lesson step of deliver', stap8, ['## Lesson']],
    ['gedragsbaseline.md', () => lees('docs/operations/gedragsbaseline.md'), ['## Lesson']],
  ] as const)('leerpunt-bewijs-weg/AC-5 %s does not name leerpunt-bewijs', (_naam, tekst, blijft) => {
    const sjabloon = lees('.github/pull_request_template.md');
    expect(sjabloon).toContain('## Lesson');
    expect(sjabloon).toContain('evidence <test path>');
    const inhoud = tekst();
    for (const deel of blijft) expect(inhoud).toContain(deel);
    expectAbsent(inhoud, /leerpunt-bewijs/, {
      recognizes: ['(job `leerpunt-bewijs`)', 'the job `leerpunt-bewijs` runs that test', 'leerpunt-bewijs.yml'],
      allows: ['docs/template/adr/0078-leerlus-met-bewijs.md', 'leerpunt-check'],
    });
  });
});

describe('leerpunt-bewijs-weg/AC-6: words without a reader', () => {
  test('leerpunt-bewijs-weg/AC-6 the word table has no concept of the evidence job', () => {
    const concepten = Object.keys(bilingual.WORDS);
    expect(concepten).toEqual(expect.arrayContaining(['lessonSection', 'lessonPlace']));
    const weg = ['lessonEvidenceSubcommands', 'lessonEvidence', 'lessonScenario'];
    expect(weg.filter((naam) => concepten.includes(naam))).toStrictEqual([]);
  });

  test('leerpunt-bewijs-weg/AC-6 the rename map has no subcommand of the evidence job', () => {
    const kaart: unknown = JSON.parse(lees('.kit/rename-map.json'));
    const subcommandos = lijst(obj(kaart)['entries'])
      .map(obj)
      .filter((regel) => regel['kind'] === 'subcommand')
      .map((regel) => String(regel['old']));
    expect(subcommandos).toContain('volg');
    expect(subcommandos.filter((naam) => ['voorbereiden', 'basis', 'draai'].includes(naam))).toStrictEqual([]);
  });
});
