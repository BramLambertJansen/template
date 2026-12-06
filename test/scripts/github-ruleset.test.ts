import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';
import { draaiRulesetScript as run, requiredChecks, ruimGhStubOp } from './helpers/gh-stub.ts';

// scripts/github-ruleset.sh (docs/nieuwe-app.md, fase 6.2): de ruleset `main` voor een app-repo, met `gh` als stub.
// De stub logt elke aanroep en bewaart de payload; er gaat niets naar GitHub.
const ROOT = path.join(import.meta.dirname, '../..');
const WORKFLOWS = path.join(ROOT, '.github/workflows');
// `diff-guard` was nooit een verplichte check; de job bestaat niet meer (ADR 0089 punt 5), de vermelding is een restant. `check-core` (ADR 0040 punt 17) is wel verplicht in de
// app-ruleset. GEWIJZIGD (templateregime AC-7, ADR 0089 punt 5): `document-status` bestaat niet meer als job en staat niet in de ruleset.
// `agent-merge` (ADR 0069): verplicht zou hij elke kritieke PR ook voor de eigenaar blokkeren.
// GEWIJZIGD (ADR 0073, bouw-PR 2): de job `check:app-init` bestaat niet meer, dus ook niet in deze lijst.
// leerpunt-check (leerpunt.yml, ADR 0078 punt 3) draait op issues, niet op een PR: nooit een verplichte check.
// GEWIJZIGD (spec dependency-achterstand): dependency-achterstand draait wekelijks op main, niet op een PR: nooit verplicht.
// GEWIJZIGD (spec toolchain-bewaking): toolchain draait wekelijks op main, niet op een PR: nooit verplicht.
const NIET_VERPLICHT = ['diff-guard', 'agent-merge', 'leerpunt-check', 'dependency-achterstand', 'toolchain'];
// De matrixdelen van een verplichte check met een samenvattende job zijn bewust geen verplichte check; de samenvattende job
// is dat wel. GEWIJZIGD (ADR 0076, ci-in-delen/AC-8): niet meer alleen gate:slow, ook gate:fast en check:new-resource.
// Exact deze namen: een andere nieuwe matrixnaam blijft letterlijk staan en laat de test falen.
const DEELNAMEN = [
  'gate:fast (${{ matrix.deel }})',
  'gate:slow (${{ matrix.deel }})',
  'check:new-resource (${{ matrix.deel }})',
];
const GITHUB_ACTIONS = 15368;
const OPDRACHT = [
  'gate:fast',
  'gate:slow',
  'secrets',
  'image',
  'check:new-resource',
  'check-core',
  'leerpunt-bewijs',
  'codeql (actions)',
  'codeql (javascript-typescript)',
  'osv-scanner',
];
const CODEQL = ['codeql (actions)', 'codeql (javascript-typescript)'];
const REGELS = ['deletion', 'non_fast_forward', 'pull_request', 'required_status_checks'];
// GEWIJZIGD (spec nieuwe-app-script, bouwstap 2, R-TEST-02): de gh-stub, `run` en `requiredChecks` staan nu in de gedeelde helper
// test/scripts/helpers/gh-stub.ts (ook voor ruleset-controle.test.ts en nieuwe-app-repo-instellingen.test.ts); gedrag ongewijzigd.
afterEach(ruimGhStubOp);

// Job-namen zoals ze op een PR verschijnen: `name:` op jobniveau, met de matrix van codeql uitgeschreven.
function checksUitWorkflows(): string[] {
  const names: string[] = [];
  for (const file of readdirSync(WORKFLOWS)) {
    if (!file.endsWith('.yml')) continue;
    const source = readFileSync(path.join(WORKFLOWS, file), 'utf8');
    const matrix = /language: \[([^\]]+)\]/.exec(source)?.[1] ?? '';
    const languages = matrix === '' ? [] : matrix.split(', ');
    for (const [, name = ''] of source.matchAll(/^ {4}name: (.+)$/gm)) {
      if (DEELNAMEN.includes(name)) continue;
      if (!name.includes('${{ matrix.language }}')) {
        names.push(name);
        continue;
      }
      for (const language of languages) names.push(name.replace('${{ matrix.language }}', language));
    }
  }
  return names.filter((name) => !NIET_VERPLICHT.includes(name)).toSorted();
}

type Check = { context: string; integration_id: number };
type Regel = { type: string; parameters?: Record<string, unknown> };

function isRegel(value: unknown): value is Regel {
  return typeof value === 'object' && value !== null && 'type' in value;
}

function isCheck(value: unknown): value is Check {
  return typeof value === 'object' && value !== null && 'context' in value;
}

function regels(payload: unknown): Regel[] {
  if (typeof payload !== 'object' || payload === null || !('rules' in payload) || !Array.isArray(payload.rules)) {
    throw new Error('payload zonder rules');
  }
  return payload.rules.filter(isRegel);
}

function checks(payload: unknown): Check[] {
  const regel = regels(payload).find((kandidaat) => kandidaat.type === 'required_status_checks');
  const lijst = regel?.parameters?.['required_status_checks'];
  if (!Array.isArray(lijst)) return [];
  return lijst.filter(isCheck);
}

// Wat de payload mist ten opzichte van de verwachte checks (leeg = compleet, alle van GitHub Actions).
function ontbrekend(payload: unknown, verwacht: string[]): string[] {
  const vanActions = checks(payload).filter((check) => check.integration_id === GITHUB_ACTIONS);
  const aanwezig = new Set(vanActions.map((check) => check.context));
  return verwacht.filter((name) => !aanwezig.has(name));
}

describe('checknamen', () => {
  test('de workflows leveren precies de checks uit de opdracht', () => {
    expect(checksUitWorkflows()).toStrictEqual(OPDRACHT.toSorted());
  });

  test('het setup-playbook noemt precies de verplichte checks uit de rulesetpayload', () => {
    const { status, payload } = run(['eigenaar/app']);
    const playbook = readFileSync(path.join(ROOT, 'docs/nieuwe-app.md'), 'utf8');
    // CHANGED (english-conversion-docs/AC-24): docs/nieuwe-app.md is English; were '**Ruleset op `main` (overdracht).**'
    // and ', alle van GitHub Actions)'.
    const rulesetSection = playbook.split('**Ruleset on `main` (owner step).**')[1]?.split('\n\n')[0] ?? '';
    const list = /\((`[^`]+`(?:,\s*`[^`]+`)*), all from GitHub Actions\)/.exec(rulesetSection)?.[1] ?? '';
    const documented = [...list.matchAll(/`([^`]+)`/g)].map(([, name = '']) => name);

    expect(status).toBe(0);
    expect(documented.toSorted()).toStrictEqual(
      checks(payload)
        .map((check) => check.context)
        .toSorted(),
    );
  });

  // GEWIJZIGD (templateregime AC-7, ADR 0089 punt 5): was "de ruleset eist document-status"; de job is weg.
  test('templateregime/AC-7 de ruleset eist document-status niet meer en blijft gelijk met de workflows', () => {
    const { status, payload } = run(['eigenaar/app']);

    expect(status).toBe(0);
    expect(checksUitWorkflows()).not.toContain('document-status');
    expect(checks(payload).map((check) => check.context)).not.toContain('document-status');
    expect(ontbrekend(payload, checksUitWorkflows())).toStrictEqual([]);
  });

  test('de controle vangt een payload met een ontbrekende check', () => {
    const { payload } = run(['eigenaar/app']);
    const zonderOsv = checks(payload).filter((check) => check.context !== 'osv-scanner');
    const kapot = { rules: [{ type: 'required_status_checks', parameters: { required_status_checks: zonderOsv } }] };

    expect(ontbrekend(kapot, checksUitWorkflows())).toStrictEqual(['osv-scanner']);
  });
});

describe('samenhang-checks-rollen/AC-1: requiredChecks is de enige lijst', () => {
  test('samenhang-checks-rollen/AC-1 requiredChecks bevat check-core', () => {
    expect(requiredChecks()).toContain('check-core');
  });

  test('samenhang-checks-rollen/AC-1 de ruleset zet precies requiredChecks', () => {
    const { status, payload } = run(['eigenaar/app']);
    expect(status).toBe(0);
    expect(
      checks(payload)
        .map((check) => check.context)
        .toSorted(),
    ).toStrictEqual(requiredChecks().toSorted());
  });

  test('samenhang-checks-rollen/AC-1 met --zonder-codeql precies requiredChecks zonder CodeQL', () => {
    const { payload } = run(['eigenaar/app', '--zonder-codeql']);
    expect(
      checks(payload)
        .map((check) => check.context)
        .toSorted(),
    ).toStrictEqual(
      requiredChecks()
        .filter((naam) => !CODEQL.includes(naam))
        .toSorted(),
    );
  });

  test('samenhang-checks-rollen/AC-1 elke workflowjob staat in requiredChecks of is bewust niet verplicht, en omgekeerd', () => {
    expect(checksUitWorkflows()).toStrictEqual(requiredChecks().toSorted());
  });

  test('ci-in-delen/AC-8 elk matrixdeel hoort bij een verplichte check met een samenvattende job', () => {
    const ci = readFileSync(path.join(WORKFLOWS, 'ci.yml'), 'utf8');
    for (const deel of DEELNAMEN) {
      const check = deel.slice(0, deel.indexOf(' ('));
      expect(requiredChecks()).toContain(check);
      expect(ci).toContain(`    name: ${deel}\n`);
      expect(ci).toContain(`    name: ${check}\n`);
    }
  });
});

describe('scripts/github-ruleset.sh', () => {
  test('nieuwe ruleset: POST met de regels uit framework §10 en alle checks van GitHub Actions', () => {
    const { status, aanroepen, payload } = run(['eigenaar/app']);
    const pullRequest = regels(payload).find((regel) => regel.type === 'pull_request');

    expect(status).toBe(0);
    // GEWIJZIGD (templateregime, ADR 0089 punt 3): de POST is niet meer de laatste aanroep (daarna volgt codeowners/errors);
    // er is precies één schrijvende aanroep.
    expect(aanroepen.filter((aanroep) => aanroep.includes('-X '))).toStrictEqual([
      'gh api -X POST repos/eigenaar/app/rulesets --input -',
    ]);
    expect(ontbrekend(payload, checksUitWorkflows())).toStrictEqual([]);
    expect(checks(payload)).toHaveLength(checksUitWorkflows().length);
    expect(payload).toMatchObject({
      name: 'main',
      target: 'branch',
      enforcement: 'active',
      bypass_actors: [],
      conditions: { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } },
    });
    expect(regels(payload).map((regel) => regel.type)).toStrictEqual(REGELS);
    expect(pullRequest?.parameters).toMatchObject({
      required_approving_review_count: 0,
      required_review_thread_resolution: true,
      allowed_merge_methods: ['merge', 'squash'],
    });
  });

  test('bestaande ruleset `main`: PUT op hetzelfde id (opnieuw draaien is veilig)', () => {
    const { status, aanroepen } = run(['eigenaar/app'], 'bestaat');

    expect(status).toBe(0);
    // GEWIJZIGD (templateregime, ADR 0089 punt 3): de PUT is niet meer de laatste aanroep (daarna volgt codeowners/errors);
    // er is precies één schrijvende aanroep.
    expect(aanroepen.filter((aanroep) => aanroep.includes('-X '))).toStrictEqual([
      'gh api -X PUT repos/eigenaar/app/rulesets/42 --input -',
    ]);
  });

  test('--zonder-codeql: alleen de twee CodeQL-checks vallen weg', () => {
    const { status, payload, stderr } = run(['eigenaar/app', '--zonder-codeql']);

    expect(status).toBe(0);
    expect(ontbrekend(payload, checksUitWorkflows())).toStrictEqual(CODEQL);
    expect(checks(payload)).toHaveLength(checksUitWorkflows().length - CODEQL.length);
    expect(stderr).toContain('niet codeql.yml of de verplichte checks van pr:verify');
    expect(stderr).toContain('rond de setup niet af');
  });

  test('private repo zonder Pro/Team: duidelijke melding, geen zichtbaarheid gewijzigd', () => {
    const { status, stderr, aanroepen } = run(['eigenaar/app'], 'upgrade');

    expect(status).not.toBe(0);
    expect(stderr).toContain('GitHub Pro');
    expect(stderr).toContain('zichtbaarheid');
    expect(aanroepen.some((regel) => /visibility|repo edit/.test(regel))).toBe(false);
  });

  test('zonder of met een ongeldige repo: gebruiksmelding, geen aanroep van gh', () => {
    for (const args of [[], ['geen-slash'], ['eigenaar/app', '--onbekend']]) {
      const { status, stderr, aanroepen } = run(args);

      expect([status, stderr.includes('Gebruik:'), aanroepen]).toStrictEqual([2, true, []]);
    }
  });
});

describe('vereiste-checks/AC-5: de runner staat in R-CI-01 en in elke workflow', () => {
  const RUNNER = 'ubuntu-26.04';

  function runners(bron: string): string[] {
    return [...bron.matchAll(/^\s*runs-on:\s*(\S+)\s*$/gm)].map(([, naam = '']) => naam);
  }

  function regelRCI01(): string {
    const framework = readFileSync(path.join(ROOT, 'docs/framework.md'), 'utf8');
    return framework.split('\n').find((regel) => regel.startsWith('- **R-CI-01**')) ?? '';
  }

  test('vereiste-checks/AC-5 R-CI-01 noemt de runner ubuntu-26.04 en geen andere Ubuntu-versie', () => {
    const regel = regelRCI01();
    expect(regel).toContain(`runner \`${RUNNER}\``);
    expectAbsent(regel, /ubuntu-(?!26\.04)\d/, {
      recognizes: ['ubuntu-24.04', 'ubuntu-22.04'],
      allows: ['ubuntu-26.04'],
    });
  });

  test('vereiste-checks/AC-5 elke runs-on in .github/workflows/*.yml is precies ubuntu-26.04', () => {
    const bestanden = readdirSync(WORKFLOWS).filter((bestand) => bestand.endsWith('.yml'));
    expect(bestanden.length).toBeGreaterThan(0);
    for (const bestand of bestanden) {
      const gevonden = runners(readFileSync(path.join(WORKFLOWS, bestand), 'utf8'));
      expect(gevonden.length, bestand).toBeGreaterThan(0);
      expect(new Set(gevonden), bestand).toStrictEqual(new Set([RUNNER]));
    }
  });

  test('vereiste-checks/AC-5 de toets vangt een andere of een ontbrekende runner', () => {
    expect(runners('jobs:\n  a:\n    runs-on: ubuntu-24.04\n  b:\n    runs-on: ubuntu-latest\n')).toStrictEqual([
      'ubuntu-24.04',
      'ubuntu-latest',
    ]);
    expect(runners('jobs:\n  a:\n    runs-on: ${{ matrix.os }}\n')).not.toContain(RUNNER);
    expect(runners('name: x\n')).toStrictEqual([]);
  });
});
