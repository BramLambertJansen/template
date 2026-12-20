import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence';
import { WORDS, conceptOf } from '../../rails/hooks/lib/bilingual.mjs';
import * as metingLib from '../../rails/hooks/lib/meting.mjs';
import * as prVerify from '../../scripts/kit/pr-verify.mjs';
import * as ratchet from '../../scripts/kit/ratchet.mjs';

// Spec docs/template/specs/schaduwmodus-weg.md: shadow mode (R-PRIN-13, ADR 0106, spec schaduwmodus) is removed. Shape
// of a removal test, as test/hooks/effecttoets-weg.test.ts. The role-gate (AC-6), release (AC-5) and gate:fast (AC-3)
// parts sit in the test files of those modules.
const ROOT = path.resolve(import.meta.dirname, '../..');
const lees = (rel: string): string => readFileSync(path.join(ROOT, rel), 'utf8');

const VERWIJDERD = [
  'scripts/kit/schaduw.mjs',
  'scripts/kit/meting-schaduw.mjs',
  '.kit/schaduw.json',
  'docs/template/adr/0106-schaduwmodus-met-tijdgrens.md',
  'docs/template/specs/schaduwmodus.md',
  'test/rails/schaduw-register.test.ts',
  'test/rails/schaduw-termijn.test.ts',
  'test/rails/schaduw-kit.ts',
  'test/rails/meting-schaduw.test.ts',
  'test/scripts/pr-verify-shadow.test.ts',
  'test/scripts/fixtures/english-conversion/rulebook/verbatim/docs__template__adr__0106-schaduwmodus-met-tijdgrens.md.json',
  'test/scripts/fixtures/english-conversion/rulebook/verbatim/docs__template__specs__schaduwmodus.md.json',
] as const;

describe('schaduwmodus-weg/AC-1: the files', () => {
  test('schaduwmodus-weg/AC-1: the shadow modules, register, ADR, spec, tests and fixtures no longer exist', () => {
    // The kit that stays exists: what stays is found, so the absence list is read against a working path check.
    expect(existsSync(path.join(ROOT, 'test/rails/repo-kit.ts'))).toBe(true);
    expect(VERWIJDERD.filter((rel) => existsSync(path.join(ROOT, rel)))).toStrictEqual([]);
  });

  test('schaduwmodus-weg/AC-1: repo-kit.ts keeps the shared helpers and drops the shadow register helpers', () => {
    const kit = lees('test/rails/repo-kit.ts');
    for (const naam of ['maakRepo', 'ratchet', 'git', 'ruimOp', 'tekst', 'GATES_TEMPLATE', 'GATES_APP', 'RATCHET'])
      expect(kit, naam).toMatch(new RegExp(`export (?:async )?(?:function|const) ${naam}\\b`));
    for (const naam of [
      'SCHADUW_MODULE',
      'SchaduwModule',
      'laad',
      'DREMPEL',
      'controle',
      'echteRegisterRijen',
      'echteRegisterSpecs',
      'zonder',
    ])
      expectAbsent(kit, new RegExp(`\\b${naam}\\b`), { recognizes: [`export const ${naam} = 1`, `x ${naam}(`] });
  });

  test('schaduwmodus-weg/AC-1: no tracked file imports schaduw-kit', () => {
    const gevonden = spawnSync('git', ['grep', '-l', '-E', 'from\\s+[\'"][^\'"]*schaduw-kit(\\.ts)?[\'"]'], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    expect(gevonden.status, gevonden.stderr).toBe(1);
    expect(gevonden.stdout).toBe('');
  });
});

describe('schaduwmodus-weg/AC-2: the ratchet module', () => {
  test('schaduwmodus-weg/AC-2: no shadow channel, no export schaduw, no check-language key', () => {
    expect(ratchet.strikt).not.toHaveProperty('schaduw-register');
    expect(ratchet.strikt).not.toHaveProperty('schaduw-termijn');
    expect(ratchet.meldingen).not.toHaveProperty('schaduw-termijn');
    expect(ratchet.meldingen).not.toHaveProperty('schaduw');
    expect(ratchet).not.toHaveProperty('schaduw');
    for (const kanalen of [ratchet.checks, ratchet.strikt, ratchet.meldingen])
      expect(Object.keys(kanalen)).not.toContain('check-language');
    // The channels that stay are really there.
    expect(Object.keys(ratchet.strikt)).toContain('ac-toets');
    expect(Object.keys(ratchet.meldingen)).toContain('check-docs');
  });
});

describe('schaduwmodus-weg/AC-4: pr-verify', () => {
  test('schaduwmodus-weg/AC-4: no shadow report and no job log reader', () => {
    expect(prVerify).toHaveProperty('checkProgress');
    for (const naam of ['shadowReport', 'shadowLines', 'gateFastParts'])
      expect(prVerify, naam).not.toHaveProperty(naam);
    expectAbsent(lees('scripts/kit/pr-verify.mjs'), /\bjobLog\b/, {
      recognizes: ['import { jobLog }', 'jobLog(repository, id)'],
    });
  });
});

describe('schaduwmodus-weg/AC-7: the rulebook', () => {
  test('schaduwmodus-weg/AC-7: framework.md defines no R-PRIN-13; normen-vervallen.md lists it as dropped', () => {
    expectAbsent(lees('docs/framework.md'), /\bR-PRIN-13\b/, {
      recognizes: ['- **R-PRIN-13** A new hook'],
      allows: ['R-PRIN-12'],
    });
    expect(lees('docs/framework.md')).toMatch(/\*\*R-PRIN-12\*\*/);
    const vervallen = lees('docs/normen-vervallen.md');
    const regel = '- R-PRIN-13 → geschrapt: shadow mode removed (framework-refactor stage D, ADR 0106 deleted)';
    const onderFramework = vervallen.split('\n## ')[1] ?? '';
    expect(onderFramework.startsWith('docs/framework.md')).toBe(true);
    expect(onderFramework.split('\n')).toContain(regel);
  });
});

// The ACs of spec english-conversion-expand that read the shadow register are changed in place by this spec.
describe('english-conversion-expand/AC-7, AC-38 and AC-40 as changed by spec schaduwmodus-weg', () => {
  const definieert = (patroon: string): string => {
    const gevonden = spawnSync('git', ['grep', '-l', '-E', patroon, '--', 'scripts', 'rails'], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    expect(gevonden.status === 0 || gevonden.status === 1, gevonden.stderr).toBe(true);
    return gevonden.stdout;
  };

  test('english-conversion-expand/AC-7 and english-conversion-expand/AC-38: no register and no altijdHard or ALTIJD_HARD', () => {
    expect(['.kit/schaduw.json', 'scripts/kit/schaduw.mjs'].filter((rel) => existsSync(path.join(ROOT, rel)))).toEqual(
      [],
    );
    // The search itself finds a definition: it is run on a name that stays (the positive control).
    expect(definieert('export (async )?function checkProgress\\b')).toContain('scripts/kit/pr-verify.mjs');
    expect(definieert('\\b(altijdHard|ALTIJD_HARD)\\b')).toBe('');
  });

  test('english-conversion-expand/AC-40: no reader of the register, no --schaduw, no weigerSchaduw', () => {
    expect(existsSync(path.join(ROOT, 'scripts/kit/meting-schaduw.mjs'))).toBe(false);
    expectAbsent(lees('scripts/kit/template-release.mjs'), /\bweigerSchaduw\b|schaduw\.json/, {
      recognizes: ['export function weigerSchaduw(', "'.kit/schaduw.json'"],
    });
    expectAbsent(lees('scripts/kit/meting.mjs'), /--schaduw|--shadow/, {
      recognizes: ["'--schaduw'", '--shadow'],
      allows: ['--sessie'],
    });
  });
});

describe('schaduwmodus-weg/AC-8: metrics and the word table', () => {
  test('schaduwmodus-weg/AC-8: no schaduwRegel, no concept shadowEvent, no flag --schaduw', () => {
    expect(metingLib).toHaveProperty('regel');
    expect(metingLib).not.toHaveProperty('schaduwRegel');
    expect(Object.keys(WORDS)).not.toContain('shadowEvent');
    expect(() => conceptOf('shadowEvent')).toThrow();
    const vlaggen = conceptOf('metricsFlags');
    expect(JSON.stringify(vlaggen)).toContain('--pr-tabel');
    expectAbsent(JSON.stringify(vlaggen), /--schaduw|--shadow/, {
      recognizes: ['["--schaduw","--shadow"]', '"--shadow"'],
    });
  });
});
