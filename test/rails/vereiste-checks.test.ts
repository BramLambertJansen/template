import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { expandAliases } from './workflow-text.ts';

// Registry of the required checks (docs/template/specs/vereiste-checks.md): what runs locally and what only in CI.
// The module is loaded typed: if `vereisteChecks` does not exist yet, an assertion fails, not an import or typecheck.
interface VereisteCheck {
  check: string;
  lokaal: string | null;
  alleenCi: string | null;
}
interface Gate {
  script: string;
  bewaakt: string;
  snel: boolean;
}
interface GatesModule {
  gates: readonly Gate[];
  vereisteChecks?: readonly VereisteCheck[];
}
const register = unsafeCast<GatesModule>(
  await import('../../scripts/kit/gates.mjs'),
  'dynamic import; the shape is in GatesModule',
);
const vereist: readonly VereisteCheck[] = register.vereisteChecks ?? [];

const ROOT = path.join(import.meta.dirname, '../..');
const lees = (bestand: string): string => readFileSync(path.join(ROOT, bestand), 'utf8');
const BEWIJS = 'pnpm pr:verify <nr> on the head SHA (R-CI-08)';

function requiredChecks(): string[] {
  const json: unknown = JSON.parse(lees('.claude/decisions.json'));
  if (typeof json !== 'object' || json === null || !('requiredChecks' in json) || !Array.isArray(json.requiredChecks))
    throw new Error('decisions.json without requiredChecks');
  return json.requiredChecks.filter((naam): naam is string => typeof naam === 'string');
}

function packageScripts(): string[] {
  const json: unknown = JSON.parse(lees('package.json'));
  if (typeof json !== 'object' || json === null || !('scripts' in json) || typeof json.scripts !== 'object')
    throw new Error('package.json without scripts');
  return Object.keys(json.scripts ?? {});
}

/** What differs between the checks of the registry and `requiredChecks`: empty = equal, in the same order. */
function afwijking(registerChecks: readonly string[], verplicht: readonly string[]): string[] {
  const afwijkend: string[] = [];
  for (const naam of verplicht) if (!registerChecks.includes(naam)) afwijkend.push(`missing: ${naam}`);
  for (const naam of registerChecks) if (!verplicht.includes(naam)) afwijkend.push(`too many: ${naam}`);
  if (afwijkend.length === 0 && registerChecks.join('|') !== verplicht.join('|')) afwijkend.push('order');
  return afwijkend;
}

/** The text block of one job in ci.yml (from `  <naam>:` to the next job at indentation 2). */
function jobBlok(ci: string, naam: string): string {
  const begin = ci.search(new RegExp(`^ {2}${naam}:\\s*$`, 'm'));
  if (begin === -1) return '';
  const rest = ci.slice(begin + 1);
  const volgende = rest.search(/^ {2}[\w-]+:\s*$/m);
  return volgende === -1 ? rest : rest.slice(0, volgende);
}

describe('vereiste-checks/AC-1: the registry follows requiredChecks', () => {
  test('vereiste-checks/AC-1 gates.mjs exports vereisteChecks with exactly the checks from requiredChecks, in order', () => {
    expect(register.vereisteChecks).toBeDefined();
    expect(
      afwijking(
        vereist.map((rij) => rij.check),
        requiredChecks(),
      ),
    ).toStrictEqual([]);
  });

  test('vereiste-checks/AC-1 the comparison catches a missing, an extra and a swapped check', () => {
    const verplicht = ['gate:fast', 'gate:slow', 'secrets'];
    expect(afwijking(['gate:fast', 'gate:slow'], verplicht)).toStrictEqual(['missing: secrets']);
    expect(afwijking([...verplicht, 'new'], verplicht)).toStrictEqual(['too many: new']);
    expect(afwijking(['gate:slow', 'gate:fast', 'secrets'], verplicht)).toStrictEqual(['order']);
    expect(afwijking(verplicht, verplicht)).toStrictEqual([]);
  });

  test('vereiste-checks/AC-1 every row has exactly the fields check, lokaal and alleenCi', () => {
    expect(vereist.length).toBeGreaterThan(0);
    for (const rij of vereist) expect(Object.keys(rij).toSorted()).toStrictEqual(['alleenCi', 'check', 'lokaal']);
  });

  test('vereiste-checks/AC-1 every local command starts with pnpm <script> and that script is in package.json', () => {
    const scripts = packageScripts();
    const lokaal = vereist.flatMap((rij) => (rij.lokaal === null ? [] : [rij.lokaal]));
    expect(lokaal.length).toBeGreaterThan(0);
    for (const commando of lokaal) {
      const script = /^pnpm ([\w:-]+)/.exec(commando)?.[1];
      expect(script, commando).toBeDefined();
      expect(scripts, commando).toContain(script);
    }
  });

  test('vereiste-checks/AC-1 the split: local or only in CI per check as the spec names them', () => {
    const rij = (check: string) => vereist.find((kandidaat) => kandidaat.check === check);
    expect(rij('gate:fast')?.lokaal).toBe('pnpm gate:fast');
    expect(rij('gate:slow')?.lokaal).toMatch(/^pnpm gate:slow/);
    expect(rij('gate:slow')?.alleenCi).toBeNull();
    expect(rij('check:new-resource')?.lokaal).toBe('pnpm check:new-resource');
    for (const check of [
      'secrets',
      'image',
      'check-core',
      'codeql (javascript-typescript)',
      'codeql (actions)',
      'osv-scanner',
      // CHANGED (spec leerpunt-bewijs-weg, owner decision 2026-12-22): without `leerpunt-bewijs`.
    ]) {
      expect(rij(check)?.lokaal, check).toBeNull();
      expect(rij(check)?.alleenCi, check).not.toBeNull();
    }
  });

  test('vereiste-checks/AC-1 gate:slow names pr:verify as the evidence without a runner', () => {
    const gateSlow = vereist.find((kandidaat) => kandidaat.check === 'gate:slow');
    expect(gateSlow?.lokaal).toContain('in the runner, R-TOOL-02');
    expect(gateSlow?.lokaal).toContain('without a runner: evidence via pnpm pr:verify <nr>');
  });

  test('vereiste-checks/AC-1 gate:fast names pnpm build and kooi.mjs --proef as CI only, check:new-resource the cage trial', () => {
    const fast = vereist.find((rij) => rij.check === 'gate:fast')?.alleenCi ?? '';
    const resource = vereist.find((rij) => rij.check === 'check:new-resource')?.alleenCi ?? '';
    expect(fast).toContain('pnpm build');
    expect(fast).toContain('kooi.mjs --proef');
    expect(resource).toContain('kooi.mjs --proef');
  });

  test('vereiste-checks/AC-1 ci.yml runs pnpm build in the shard checks and the cage trial in both jobs', () => {
    // CHANGED (workflow-shared-steps): the shared steps of ci.yml stand once, so read it with its aliases written out.
    const ci = expandAliases(lees('.github/workflows/ci.yml'));
    const fast = jobBlok(ci, 'gate-fast-part');
    const resource = jobBlok(ci, 'new-resource-part');
    expect(fast).toMatch(/- if: matrix\.deel == 'checks'\n\s+run: pnpm build\n/);
    expect(fast).toContain('node scripts/kit/kooi.mjs --proef');
    expect(resource).toContain('node scripts/kit/kooi.mjs --proef');
    expect(resource).not.toContain('pnpm build');
  });

  test('vereiste-checks/AC-1 jobBlok finds no step that is in another job', () => {
    expect(jobBlok('jobs:\n  a:\n    x: 1\n  b:\n    run: pnpm build\n', 'a')).not.toContain('pnpm build');
    expect(jobBlok('jobs:\n  a:\n    x: 1\n', 'does-not-exist')).toBe('');
  });
});

describe('vereiste-checks/AC-2: feiten.mjs gates', () => {
  function feiten(...args: string[]): string {
    const result = spawnSync(process.execPath, ['scripts/kit/feiten.mjs', 'gates', ...args], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    expect(result.status, result.stderr).toBe(0);
    return result.stdout;
  }

  function regel(check: string, rij: VereisteCheck | undefined): string {
    if (rij === undefined) return `unknown: ${check}`;
    if (rij.lokaal === null) return `- required ${check} · CI only · evidence: ${BEWIJS}`;
    if (rij.alleenCi === null) return `- required ${check} · local: ${rij.lokaal}`;
    return `- required ${check} · local: ${rij.lokaal} · only in CI: ${rij.alleenCi}; evidence: ${BEWIJS}`;
  }

  test('vereiste-checks/AC-2 after the gates there is exactly one line per required check, in the form from the spec', () => {
    const regels = feiten().split('\n');
    const vereisteRegels = regels.filter((r) => r.startsWith('- required '));
    expect(vereisteRegels).toStrictEqual(
      requiredChecks().map((check) =>
        regel(
          check,
          vereist.find((r) => r.check === check),
        ),
      ),
    );
    const eersteVereist = regels.findIndex((r) => r.startsWith('- required '));
    const laatsteGate = regels.findLastIndex((r) => r.startsWith('- pnpm '));
    expect(eersteVereist).toBeGreaterThan(laatsteGate);
  });

  test('vereiste-checks/AC-2 a line with a local command does not say CI only, a line without one does, with pr:verify', () => {
    const vereisteRegels = feiten()
      .split('\n')
      .filter((r) => r.startsWith('- required '));
    const gateSlow = vereisteRegels.find((r) => r.startsWith('- required gate:slow · '));
    const secrets = vereisteRegels.find((r) => r.startsWith('- required secrets · '));
    expect(gateSlow).toContain('local: pnpm gate:slow');
    expect(gateSlow).not.toContain('CI only');
    // CHANGED (spec vereiste-checks, gate:slow row; #1352): the local command now notes pr:verify as the evidence without a
    // runner, so the line holds no `evidence:` field, not the absence of pr:verify altogether.
    expect(gateSlow).not.toContain(`evidence: ${BEWIJS}`);
    expect(secrets).toBe(`- required secrets · CI only · evidence: ${BEWIJS}`);
  });

  test('vereiste-checks/AC-2 the line of gate:fast names pnpm build and ends with the evidence via pr:verify', () => {
    const fast = feiten()
      .split('\n')
      .find((r) => r.startsWith('- required gate:fast · '));
    expect(fast).toContain('local: pnpm gate:fast');
    expect(fast).toContain('pnpm build');
    expect(fast?.endsWith(`· only in CI: ${fast.split('· only in CI: ')[1] ?? ''}`)).toBe(true);
    expect(fast).toMatch(/; evidence: pnpm pr:verify <nr> on the head SHA \(R-CI-08\)$/);
  });

  test('vereiste-checks/AC-2 the gate rows in the text stay as they are now', () => {
    const gaterijen = feiten()
      .split('\n')
      .filter((r) => r.startsWith('- pnpm '));
    expect(gaterijen).toStrictEqual(
      register.gates.map((gate) => `- pnpm ${gate.script} · ${gate.snel ? 'snel' : 'traag'} · ${gate.bewaakt}`),
    );
  });

  test('vereiste-checks/AC-2 --json is one array: the gate rows unchanged, then per required check a row with exactly five fields', () => {
    const json: unknown = JSON.parse(feiten('--json'));
    const rijen: unknown = typeof json === 'object' && json !== null && 'gates' in json ? json.gates : undefined;
    expect(Array.isArray(rijen)).toBe(true);
    const lijst = Array.isArray(rijen) ? unsafeCast<Record<string, unknown>[]>(rijen, 'just checked as an array') : [];
    const gaterijen = lijst.filter((rij) => rij['soort'] !== 'vereist');
    expect(gaterijen).toStrictEqual(
      register.gates.map((gate) => ({
        script: `pnpm ${gate.script}`,
        soort: gate.snel ? 'snel' : 'traag',
        bewaakt: gate.bewaakt,
      })),
    );
    expect(lijst.slice(0, gaterijen.length)).toStrictEqual(gaterijen);
    const vereisteRijen = lijst.slice(gaterijen.length);
    expect(vereisteRijen).toStrictEqual(
      requiredChecks().map((check) => {
        const rij = vereist.find((kandidaat) => kandidaat.check === check);
        return { soort: 'vereist', check, lokaal: rij?.lokaal, alleenCi: rij?.alleenCi, bewijs: BEWIJS };
      }),
    );
    for (const rij of vereisteRijen)
      expect(Object.keys(rij).toSorted()).toStrictEqual(['alleenCi', 'bewijs', 'check', 'lokaal', 'soort']);
  });

  test('vereiste-checks/AC-2 the line form of the test itself: a missing registry row never equals a valid line', () => {
    expect(regel('secrets', undefined)).not.toBe(`- required secrets · CI only · evidence: ${BEWIJS}`);
  });
});

// GEWIJZIGD (english-conversion-rulebook/AC-12): docs/dod.md is English; the heading matcher stays a heading matcher
// on `## Always`, and the sentence assertions became key words per point (spec english-conversion-rulebook, D14).
describe('vereiste-checks/AC-3: docs/dod.md first point under Always', () => {
  function eerstePunt(dod: string): string {
    const na = dod.split(/^## Always\s*$/m)[1] ?? '';
    return na.split('\n').find((r) => r.startsWith('- [ ] ')) ?? '';
  }

  /** What the point lacks against the spec; empty = in order. */
  function tekort(punt: string): string[] {
    const eis: [string, boolean][] = [
      ['locally run required checks with a local command', /locally/.test(punt) && /required checks?/.test(punt)],
      ['reference to feiten.mjs gates', punt.includes('node scripts/kit/feiten.mjs gates')],
      ['evidence with pr:verify on the head SHA', /pnpm pr:verify <nr>[^.]*head[- ]SHA/.test(punt)],
      ['the old sentence is gone', !punt.includes('Run every required check that already exists')],
      ['passed result', punt.includes('passed')],
      ['owner approval', punt.includes('approval')],
      // CHANGED (roadmap-removed, ADR 0134): the exception hangs on an open issue instead of an open roadmap item, and
      // opening or reopening an issue replaces reopening a roadmap item as the bypass that does not count.
      ['exception open issue', punt.includes('does not exist yet') && /issue is open/.test(punt)],
      ['line about opening an issue', punt.includes('Opening or reopening an issue to bypass a check does not count.')],
    ];
    return eis.filter(([, ok]) => !ok).map(([naam]) => naam);
  }

  test('vereiste-checks/AC-3 english-conversion-rulebook/AC-12 the first point under Always meets the spec and keeps the rest', () => {
    const punt = eerstePunt(lees('docs/dod.md'));
    expect(punt).toContain('requiredChecks');
    expect(tekort(punt)).toStrictEqual([]);
  });

  test('english-conversion-rulebook/AC-12 the heading Always is missing in the Dutch base', () => {
    const nl = '# Definition of Done\n\n## Altijd\n\n- [ ] Vereiste checks zijn precies `requiredChecks`.\n';
    expect(eerstePunt(nl)).toBe('');
  });

  test('vereiste-checks/AC-3 the test catches the old point and a point without a reference to feiten.mjs gates', () => {
    const oud =
      '- [ ] Required checks are exactly `requiredChecks`. Run every required check that already exists, record the passed result; approval of the owner; does not exist yet (`[ ]`); `docs/roadmap.md` is a protected path.';
    expect(tekort(oud)).toContain('the old sentence is gone');
    expect(tekort(oud)).toContain('reference to feiten.mjs gates');
    expect(tekort(oud)).toContain('evidence with pr:verify on the head SHA');
  });

  test('english-conversion-rulebook/AC-12 every key word is needed: a point without that word fails', () => {
    const punt = eerstePunt(lees('docs/dod.md'));
    for (const woord of [
      'locally',
      'required check',
      'node scripts/kit/feiten.mjs gates',
      'head SHA',
      'passed',
      'approval',
      'does not exist yet',
      'issue is open',
      'Opening or reopening an issue to bypass a check does not count.',
    ]) {
      expect(tekort(punt.replaceAll(woord, 'XXX')).length).toBeGreaterThan(0);
    }
  });
});
