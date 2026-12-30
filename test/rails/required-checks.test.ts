import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { expandAliases } from './workflow-text.ts';

// Registry of the required checks (docs/template/specs/vereiste-checks.md): what runs locally and what only in CI.
// The module is loaded typed: if `requiredChecks` does not exist yet, an assertion fails, not an import or typecheck.
interface RequiredCheck {
  check: string;
  local: string | null;
  onlyCi: string | null;
}
interface Gate {
  script: string;
  guarded: string;
  fast: boolean;
}
interface GatesModule {
  gates: readonly Gate[];
  requiredChecks?: readonly RequiredCheck[];
}
const register = unsafeCast<GatesModule>(
  await import('../../scripts/kit/gates.mjs'),
  'dynamic import; the shape is in GatesModule',
);
const required: readonly RequiredCheck[] = register.requiredChecks ?? [];

const ROOT = path.join(import.meta.dirname, '../..');
const read = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8');
const EVIDENCE = 'pnpm pr:verify <nr> on the head SHA (R-CI-08)';

function requiredChecks(): string[] {
  const json: unknown = JSON.parse(read('.claude/decisions.json'));
  if (typeof json !== 'object' || json === null || !('requiredChecks' in json) || !Array.isArray(json.requiredChecks))
    throw new Error('decisions.json without requiredChecks');
  return json.requiredChecks.filter((name): name is string => typeof name === 'string');
}

function packageScripts(): string[] {
  const json: unknown = JSON.parse(read('package.json'));
  if (typeof json !== 'object' || json === null || !('scripts' in json) || typeof json.scripts !== 'object')
    throw new Error('package.json without scripts');
  return Object.keys(json.scripts ?? {});
}

/** What differs between the checks of the registry and `requiredChecks`: empty = equal, in the same order. */
function deviation(registerChecks: readonly string[], mandatory: readonly string[]): string[] {
  const deviating: string[] = [];
  for (const name of mandatory) if (!registerChecks.includes(name)) deviating.push(`missing: ${name}`);
  for (const name of registerChecks) if (!mandatory.includes(name)) deviating.push(`too many: ${name}`);
  if (deviating.length === 0 && registerChecks.join('|') !== mandatory.join('|')) deviating.push('order');
  return deviating;
}

/** The text block of one job in ci.yml (from `  <name>:` to the next job at indentation 2). */
function jobBlock(ci: string, name: string): string {
  const begin = ci.search(new RegExp(`^ {2}${name}:\\s*$`, 'm'));
  if (begin === -1) return '';
  const rest = ci.slice(begin + 1);
  const next = rest.search(/^ {2}[\w-]+:\s*$/m);
  return next === -1 ? rest : rest.slice(0, next);
}

describe('vereiste-checks/AC-1: the registry follows requiredChecks', () => {
  test('vereiste-checks/AC-1 gates.mjs exports requiredChecks with exactly the checks from requiredChecks, in order', () => {
    expect(register.requiredChecks).toBeDefined();
    expect(
      deviation(
        required.map((row) => row.check),
        requiredChecks(),
      ),
    ).toStrictEqual([]);
  });

  test('vereiste-checks/AC-1 the comparison catches a missing, an extra and a swapped check', () => {
    const mandatory = ['gate:fast', 'gate:slow', 'secrets'];
    expect(deviation(['gate:fast', 'gate:slow'], mandatory)).toStrictEqual(['missing: secrets']);
    expect(deviation([...mandatory, 'new'], mandatory)).toStrictEqual(['too many: new']);
    expect(deviation(['gate:slow', 'gate:fast', 'secrets'], mandatory)).toStrictEqual(['order']);
    expect(deviation(mandatory, mandatory)).toStrictEqual([]);
  });

  test('vereiste-checks/AC-1 every row has exactly the fields check, lokaal and onlyCi', () => {
    expect(required.length).toBeGreaterThan(0);
    for (const row of required) expect(Object.keys(row).toSorted()).toStrictEqual(['check', 'local', 'onlyCi']);
  });

  test('vereiste-checks/AC-1 every local command starts with pnpm <script> and that script is in package.json', () => {
    const scripts = packageScripts();
    const local = required.flatMap((row) => (row.local === null ? [] : [row.local]));
    expect(local.length).toBeGreaterThan(0);
    for (const command of local) {
      const script = /^pnpm ([\w:-]+)/.exec(command)?.[1];
      expect(script, command).toBeDefined();
      expect(scripts, command).toContain(script);
    }
  });

  test('vereiste-checks/AC-1 the split: local or only in CI per check as the spec names them', () => {
    const row = (check: string) => required.find((candidate) => candidate.check === check);
    expect(row('gate:fast')?.local).toBe('pnpm gate:fast');
    expect(row('gate:slow')?.local).toMatch(/^pnpm gate:slow/);
    expect(row('gate:slow')?.onlyCi).toBeNull();
    expect(row('check:new-resource')?.local).toBe('pnpm check:new-resource');
    for (const check of [
      'secrets',
      'image',
      'check-core',
      'codeql (javascript-typescript)',
      'codeql (actions)',
      'osv-scanner',
      // CHANGED (spec leerpunt-bewijs-weg, owner decision 2026-12-22): without `leerpunt-bewijs`.
    ]) {
      expect(row(check)?.local, check).toBeNull();
      expect(row(check)?.onlyCi, check).not.toBeNull();
    }
  });

  test('vereiste-checks/AC-1 gate:slow names pr:verify as the evidence without a runner', () => {
    const gateSlow = required.find((candidate) => candidate.check === 'gate:slow');
    expect(gateSlow?.local).toContain('in the runner, R-TOOL-02');
    expect(gateSlow?.local).toContain('without a runner: evidence via pnpm pr:verify <nr>');
  });

  test('vereiste-checks/AC-1 gate:fast names pnpm build and cage.mjs --trial as CI only, check:new-resource the cage trial', () => {
    const fast = required.find((row) => row.check === 'gate:fast')?.onlyCi ?? '';
    const resource = required.find((row) => row.check === 'check:new-resource')?.onlyCi ?? '';
    expect(fast).toContain('pnpm build');
    expect(fast).toContain('cage.mjs --trial');
    expect(resource).toContain('cage.mjs --trial');
  });

  test('vereiste-checks/AC-1 ci.yml runs pnpm build in the shard checks and the cage trial in both jobs', () => {
    // CHANGED (workflow-shared-steps): the shared steps of ci.yml stand once, so read it with its aliases written out.
    const ci = expandAliases(read('.github/workflows/ci.yml'));
    const fast = jobBlock(ci, 'gate-fast-part');
    const resource = jobBlock(ci, 'new-resource-part');
    expect(fast).toMatch(/- if: matrix\.shard == 'checks'\n\s+run: pnpm build\n/);
    expect(fast).toContain('node scripts/kit/cage.mjs --trial');
    expect(resource).toContain('node scripts/kit/cage.mjs --trial');
    expect(resource).not.toContain('pnpm build');
  });

  test('vereiste-checks/AC-1 jobBlock finds no step that is in another job', () => {
    expect(jobBlock('jobs:\n  a:\n    x: 1\n  b:\n    run: pnpm build\n', 'a')).not.toContain('pnpm build');
    expect(jobBlock('jobs:\n  a:\n    x: 1\n', 'does-not-exist')).toBe('');
  });
});

describe('vereiste-checks/AC-2: facts.mjs gates', () => {
  function facts(...args: string[]): string {
    const result = spawnSync(process.execPath, ['scripts/kit/facts.mjs', 'gates', ...args], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    expect(result.status, result.stderr).toBe(0);
    return result.stdout;
  }

  function line(check: string, row: RequiredCheck | undefined): string {
    if (row === undefined) return `unknown: ${check}`;
    if (row.local === null) return `- required ${check} · CI only · evidence: ${EVIDENCE}`;
    if (row.onlyCi === null) return `- required ${check} · local: ${row.local}`;
    return `- required ${check} · local: ${row.local} · only in CI: ${row.onlyCi}; evidence: ${EVIDENCE}`;
  }

  test('vereiste-checks/AC-2 after the gates there is exactly one line per required check, in the form from the spec', () => {
    const lines = facts().split('\n');
    const requiredLines = lines.filter((r) => r.startsWith('- required '));
    expect(requiredLines).toStrictEqual(
      requiredChecks().map((check) =>
        line(
          check,
          required.find((r) => r.check === check),
        ),
      ),
    );
    const firstRequired = lines.findIndex((r) => r.startsWith('- required '));
    const lastGate = lines.findLastIndex((r) => r.startsWith('- pnpm '));
    expect(firstRequired).toBeGreaterThan(lastGate);
  });

  test('vereiste-checks/AC-2 a line with a local command does not say CI only, a line without one does, with pr:verify', () => {
    const requiredLines = facts()
      .split('\n')
      .filter((r) => r.startsWith('- required '));
    const gateSlow = requiredLines.find((r) => r.startsWith('- required gate:slow · '));
    const secrets = requiredLines.find((r) => r.startsWith('- required secrets · '));
    expect(gateSlow).toContain('local: pnpm gate:slow');
    expect(gateSlow).not.toContain('CI only');
    // CHANGED (spec vereiste-checks, gate:slow row; #1352): the local command now notes pr:verify as the evidence without a
    // runner, so the line holds no `evidence:` field, not the absence of pr:verify altogether.
    expect(gateSlow).not.toContain(`evidence: ${EVIDENCE}`);
    expect(secrets).toBe(`- required secrets · CI only · evidence: ${EVIDENCE}`);
  });

  test('vereiste-checks/AC-2 the line of gate:fast names pnpm build and ends with the evidence via pr:verify', () => {
    const fast = facts()
      .split('\n')
      .find((r) => r.startsWith('- required gate:fast · '));
    expect(fast).toContain('local: pnpm gate:fast');
    expect(fast).toContain('pnpm build');
    expect(fast?.endsWith(`· only in CI: ${fast.split('· only in CI: ')[1] ?? ''}`)).toBe(true);
    expect(fast).toMatch(/; evidence: pnpm pr:verify <nr> on the head SHA \(R-CI-08\)$/);
  });

  test('vereiste-checks/AC-2 the gate rows in the text stay as they are now', () => {
    const gateRows = facts()
      .split('\n')
      .filter((r) => r.startsWith('- pnpm '));
    expect(gateRows).toStrictEqual(
      register.gates.map((gate) => `- pnpm ${gate.script} · ${gate.fast ? 'fast' : 'slow'} · ${gate.guarded}`),
    );
  });

  test('vereiste-checks/AC-2 --json is one array: the gate rows unchanged, then per required check a row with exactly five fields', () => {
    const json: unknown = JSON.parse(facts('--json'));
    const rows: unknown = typeof json === 'object' && json !== null && 'gates' in json ? json.gates : undefined;
    expect(Array.isArray(rows)).toBe(true);
    const list = Array.isArray(rows) ? unsafeCast<Record<string, unknown>[]>(rows, 'just checked as an array') : [];
    const gateRows = list.filter((row) => row['kind'] !== 'required');
    expect(gateRows).toStrictEqual(
      register.gates.map((gate) => ({
        script: `pnpm ${gate.script}`,
        kind: gate.fast ? 'fast' : 'slow',
        guarded: gate.guarded,
      })),
    );
    expect(list.slice(0, gateRows.length)).toStrictEqual(gateRows);
    const requiredRows = list.slice(gateRows.length);
    expect(requiredRows).toStrictEqual(
      requiredChecks().map((check) => {
        const row = required.find((candidate) => candidate.check === check);
        return { kind: 'required', check, local: row?.local, onlyCi: row?.onlyCi, evidence: EVIDENCE };
      }),
    );
    for (const row of requiredRows)
      expect(Object.keys(row).toSorted()).toStrictEqual(['check', 'evidence', 'kind', 'local', 'onlyCi']);
  });

  test('vereiste-checks/AC-2 the line form of the test itself: a missing registry row never equals a valid line', () => {
    expect(line('secrets', undefined)).not.toBe(`- required secrets · CI only · evidence: ${EVIDENCE}`);
  });
});

// CHANGED (english-conversion-rulebook/AC-12, AC text holds): docs/dod.md is English; the heading matcher stays a heading matcher
// on `## Always`, and the sentence assertions became key words per point (spec english-conversion-rulebook, D14).
describe('vereiste-checks/AC-3: docs/dod.md first point under Always', () => {
  function firstPoint(dod: string): string {
    const after = dod.split(/^## Always\s*$/m)[1] ?? '';
    return after.split('\n').find((r) => r.startsWith('- [ ] ')) ?? '';
  }

  /** What the point lacks against the spec; empty = in order. */
  function shortage(point: string): string[] {
    const demand: [string, boolean][] = [
      ['locally run required checks with a local command', /locally/.test(point) && /required checks?/.test(point)],
      ['reference to facts.mjs gates', point.includes('node scripts/kit/facts.mjs gates')],
      ['evidence with pr:verify on the head SHA', /pnpm pr:verify <nr>[^.]*head[- ]SHA/.test(point)],
      ['the old sentence is gone', !point.includes('Run every required check that already exists')],
      ['passed result', point.includes('passed')],
      ['owner approval', point.includes('approval')],
      // CHANGED (roadmap-removed, ADR 0134): the exception hangs on an open issue instead of an open roadmap item, and
      // opening or reopening an issue replaces reopening a roadmap item as the bypass that does not count.
      ['exception open issue', point.includes('does not exist yet') && /issue is open/.test(point)],
      [
        'line about opening an issue',
        point.includes('Opening or reopening an issue to bypass a check does not count.'),
      ],
    ];
    return demand.filter(([, ok]) => !ok).map(([name]) => name);
  }

  test('vereiste-checks/AC-3 english-conversion-rulebook/AC-12 the first point under Always meets the spec and keeps the rest', () => {
    const point = firstPoint(read('docs/dod.md'));
    expect(point).toContain('requiredChecks');
    expect(shortage(point)).toStrictEqual([]);
  });

  test('english-conversion-rulebook/AC-12 the heading Always is missing in the Dutch base', () => {
    const nl = '# Definition of Done\n\n## Altijd\n\n- [ ] Vereiste checks zijn precies `requiredChecks`.\n';
    expect(firstPoint(nl)).toBe('');
  });

  test('vereiste-checks/AC-3 the test catches the old point and a point without a reference to facts.mjs gates', () => {
    const old =
      '- [ ] Required checks are exactly `requiredChecks`. Run every required check that already exists, record the passed result; approval of the owner; does not exist yet (`[ ]`); `docs/roadmap.md` is a protected path.';
    expect(shortage(old)).toContain('the old sentence is gone');
    expect(shortage(old)).toContain('reference to facts.mjs gates');
    expect(shortage(old)).toContain('evidence with pr:verify on the head SHA');
  });

  test('english-conversion-rulebook/AC-12 every key word is needed: a point without that word fails', () => {
    const point = firstPoint(read('docs/dod.md'));
    for (const word of [
      'locally',
      'required check',
      'node scripts/kit/facts.mjs gates',
      'head SHA',
      'passed',
      'approval',
      'does not exist yet',
      'issue is open',
      'Opening or reopening an issue to bypass a check does not count.',
    ]) {
      expect(shortage(point.replaceAll(word, 'XXX')).length).toBeGreaterThan(0);
    }
  });
});
