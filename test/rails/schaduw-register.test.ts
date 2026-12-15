import { afterEach, describe, expect, test, vi } from 'vitest';
import { DREMPEL, controle, laad, maakRepo, ruimOp, tekst, zonder } from './schaduw-kit';

// Spec schaduwmodus (docs/template/specs/schaduwmodus.md), AC-1 to AC-4 and AC-15: the channel `schaduw-register`.
// Tests before the build; the API is in schaduw-kit.ts. Temporary git repos with an origin/main ref as merge base.
afterEach(() => {
  vi.unstubAllEnvs();
  ruimOp();
});

const vorm = (veld: string) => `field ${veld} is missing or lacks the shape from the spec schaduwmodus`;
const TE_LANG = 'more than 14 days after the start';
const ALTIJD = 'must always be hard at once (ADR 0106 point 2); this check cannot be in shadow';
const AL_AANGEPAST = 'already adjusted once; the decision is now hard or removed (ADR 0106 point 6)';
const ZONDER_DREMPEL = 'adjusted without another threshold; an adjustment changes the threshold (ADR 0106 point 6)';
const VERLENGD =
  'end date later than on the merge-base without raising aangepast; extending with the same check and threshold is not possible (ADR 0106 point 5)';

async function register(opzet: Parameters<typeof maakRepo>[0]) {
  const { registerViolations } = await laad();
  return registerViolations(maakRepo(opzet));
}

describe('schaduw-register: the schema', { timeout: 60_000 }, () => {
  test('schaduwmodus/AC-1: a row without drempel gives the strict violation <naam>:veld drempel', async () => {
    const violations = await register({ register: [zonder(controle(), 'drempel')] });
    expect(violations.map((violation) => violation.key)).toEqual(['proef:veld drempel']);
    expect(violations[0]?.message).toContain(vorm('drempel'));
  });

  test('schaduwmodus/AC-1: a row without eind gives <naam>:veld eind', async () => {
    const violations = await register({ register: [zonder(controle(), 'eind')] });
    expect(violations.map((violation) => violation.key)).toEqual(['proef:veld eind']);
    expect(violations[0]?.message).toContain(vorm('eind'));
  });

  test('schaduwmodus/AC-1: a valid row, an unknown field, a duplicate name and a missing spec', async () => {
    expect(await register({ register: [controle()] })).toEqual([]);
    expect(tekst(await register({ register: [controle({ extra: 1 })] }))).toContain('proef: unknown field extra');
    expect(tekst(await register({ register: [controle(), controle()] }))).toContain('proef: is in the registry twice');
    const geenSpec = controle({ spec: 'docs/template/specs/bestaat-niet.md' });
    expect(tekst(await register({ register: [geenSpec] }))).toContain(
      'proef: spec docs/template/specs/bestaat-niet.md does not exist',
    );
    expect(tekst(await register({ register: [controle({ spec: 'docs/specs/x.md' })] }))).toContain(
      'proef: spec docs/specs/x.md',
    );
  });

  test('schaduwmodus/AC-1: an invalid name is called #<index>; an end before the start is red', async () => {
    expect((await register({ register: [controle({ naam: 'Wrong Name' })] })).map((v) => v.key)[0]).toMatch(/^#0:/);
    const violations = await register({ register: [controle({ start: '2026-11-10', eind: '2026-11-09' })] });
    expect(tekst(violations)).toContain('proef: end date 2026-11-09 lies before the start 2026-11-10');
  });

  test('schaduwmodus/AC-1: a missing or non-list registry is red, an invalid gates.json makes the check throw', async () => {
    const { registerViolations } = await laad();
    const ontbreekt = registerViolations(maakRepo({ register: null }));
    expect(tekst(await ontbreekt)).toContain('.kit/schaduw.json is missing; an empty registry is []');
    const geenLijst = registerViolations(maakRepo({ register: '{}' }));
    expect(tekst(await geenLijst)).toContain('.kit/schaduw.json is no JSON list');
    const kapot = maakRepo({ gates: '{ no json' });
    await expect((async () => registerViolations(kapot))()).rejects.toThrow();
  });
});

describe('schaduw-register: the term of 14 days', { timeout: 60_000 }, () => {
  test('schaduwmodus/AC-2: end 2026-11-16 with start 2026-11-01 is too long; end 2026-11-15 is not', async () => {
    const lang = await register({ register: [controle({ start: '2026-11-01', eind: '2026-11-16' })] });
    expect(tekst(lang)).toContain(`proef: end date 2026-11-16 lies ${TE_LANG} 2026-11-01 (ADR 0106 point 3)`);
    const precies = await register({ register: [controle({ start: '2026-11-01', eind: '2026-11-15' })] });
    expect(tekst(precies)).not.toContain(TE_LANG);
    expect(precies).toEqual([]);
  });
});

const ALTIJD_HARD_IDS = [
  'R-AUTH-07',
  'R-ROL-08',
  'R-ROL-99',
  'R-WERK-09',
  'R-CODE-03',
  'R-TEST-02',
  'R-TEST-03',
  'R-TEST-04',
  'R-DB-01',
  'R-DB-05',
  'R-DB-09',
  'R-CODE-08',
  'R-SEC-01',
  'R-SEC-02',
  'R-SEC-03',
  'R-SEC-04',
  'R-SEC-05',
  'R-SEC-06',
  'R-SEC-08',
  'R-LAAG-08',
  'R-CI-01',
  'R-CI-07',
  'R-REPO-02',
  'R-PRINC-04',
];

describe('schaduw-register: ALTIJD_HARD', { timeout: 60_000 }, () => {
  test.each(ALTIJD_HARD_IDS)('schaduwmodus/AC-3: %s must always be hard at once', async (rid) => {
    const violations = await register({ register: [controle({ rids: [rid] })] });
    expect(tekst(violations)).toContain(`${rid} ${ALTIJD}`);
    expect(violations.every((violation) => violation.key.startsWith('proef:'))).toBe(true);
  });

  test.each(['R-WEB-01', 'R-CODE-02', 'R-DB-04', 'R-ROLX-01'])(
    'schaduwmodus/AC-3: %s may be in shadow',
    async (rid) => {
      const violations = await register({ register: [controle({ rids: [rid] })] });
      expect(tekst(violations)).not.toContain('must always be hard at once');
      expect(violations).toEqual([]);
    },
  );

  test('schaduwmodus/AC-3: one R-id from ALTIJD_HARD next to an allowed id makes the row red', async () => {
    const violations = await register({ register: [controle({ rids: ['R-WEB-01', 'R-SEC-06'] })] });
    expect(tekst(violations)).toContain(`R-SEC-06 ${ALTIJD}`);
    expect(tekst(violations)).not.toContain(`R-WEB-01 ${ALTIJD}`);
  });
});

describe('schaduw-register: aangepast and extending', { timeout: 60_000 }, () => {
  test('schaduwmodus/AC-4: aangepast 2 is a schema error', async () => {
    const violations = await register({ register: [controle({ aangepast: 2 })] });
    expect(violations).toHaveLength(1);
    expect(tekst(violations)).toContain(vorm('aangepast'));
  });

  test('schaduwmodus/AC-4: a later end with aangepast at 0 gives exactly one violation', async () => {
    const violations = await register({
      basis: [controle({ eind: '2026-11-10' })],
      register: [controle({ eind: '2026-11-12' })],
    });
    expect(violations).toHaveLength(1);
    expect(violations[0]?.message).toContain(VERLENGD);
  });

  test('schaduwmodus/AC-4: a row that is not on the merge-base, or an earlier end, is no extension', async () => {
    expect(await register({ basis: [], register: [controle({ eind: '2026-11-12' })] })).toEqual([]);
    const korter = await register({
      basis: [controle({ eind: '2026-11-12' })],
      register: [controle({ eind: '2026-11-10' })],
    });
    expect(korter).toEqual([]);
  });

  // CHANGED (gate-basis/AC-5): `registerViolations` no longer has `{ ci }`; without a base the key is `geen-basis`
  // (was `merge-base`) and the result red, locally and in CI, with `schaduw-register: no base: …`.
  test.each(['', 'true'])(
    'schaduwmodus/AC-4: without a base there is one strict violation geen-basis (GITHUB_ACTIONS=%s)',
    async (ci) => {
      vi.stubEnv('GITHUB_ACTIONS', ci);
      const { registerViolations } = await laad();
      const dir = maakRepo({ register: [controle()], zonderOrigin: true });
      const violations = await registerViolations(dir);
      expect(violations.map((violation) => violation.key)).toEqual(['geen-basis']);
      expect(violations[0]?.message.startsWith('schaduw-register: no base: ')).toBe(true);
      expect(violations[0]?.message).toContain('git fetch origin main');
    },
  );

  test('schaduwmodus/AC-15: aangepast 0 to 1 with the same threshold is red, with another threshold it is not', async () => {
    const basis = controle({ eind: '2026-11-10', aangepast: 0 });
    const zelfde = await register({ basis: [basis], register: [controle({ eind: '2026-11-14', aangepast: 1 })] });
    expect(zelfde).toHaveLength(1);
    expect(zelfde[0]?.message).toContain(ZONDER_DREMPEL);
    const anders = controle({
      eind: '2026-11-14',
      aangepast: 1,
      drempel: { ...DREMPEL, aanpassen: 'fewer than 3 hits' },
    });
    expect(await register({ basis: [basis], register: [anders] })).toEqual([]);
  });

  test.each([
    ['another end', { eind: '2026-11-12' }],
    ['another start', { start: '2026-11-02' }],
    ['another threshold', { drempel: { ...DREMPEL, hard: 'another threshold' } }],
    ['a lower aangepast', { aangepast: 0 }],
  ])('schaduwmodus/AC-15: aangepast 1 on the base and HEAD has %s: already adjusted once', async (_naam, wijziging) => {
    const basis = controle({ aangepast: 1 });
    const violations = await register({ basis: [basis], register: [controle({ aangepast: 1, ...wijziging })] });
    expect(violations).toHaveLength(1);
    expect(violations[0]?.message).toContain(AL_AANGEPAST);
  });

  test('schaduwmodus/AC-15: aangepast 1 on the base and a later end gives only "already adjusted once"', async () => {
    const violations = await register({
      basis: [controle({ aangepast: 1 })],
      register: [controle({ aangepast: 1, eind: '2026-11-12' })],
    });
    expect(violations).toHaveLength(1);
    expect(tekst(violations)).toContain(AL_AANGEPAST);
    expect(tekst(violations)).not.toContain('end date later than on the merge-base');
    expect(tekst(violations)).not.toContain(ZONDER_DREMPEL);
  });

  test('schaduwmodus/AC-15: an unchanged row with aangepast 1 is green', async () => {
    const regel = controle({ aangepast: 1 });
    expect(await register({ basis: [regel], register: [regel] })).toEqual([]);
  });
});

describe('schaduw-register: another threshold without aangepast (B-7)', { timeout: 60_000 }, () => {
  const ANDERE_DREMPEL =
    'threshold differs from the merge-base without raising aangepast; an adjustment raises aangepast (ADR 0106 point 6)';
  const anders = { ...DREMPEL, aanpassen: 'fewer than 3 hits' };

  test('schaduwmodus/AC-16: another threshold with aangepast 0 gives exactly one violation', async () => {
    const violations = await register({ basis: [controle()], register: [controle({ drempel: anders })] });
    expect(violations).toHaveLength(1);
    expect(violations[0]?.message).toContain(ANDERE_DREMPEL);
  });

  test('schaduwmodus/AC-16: another threshold with a later end still gives exactly one violation', async () => {
    const violations = await register({
      basis: [controle({ eind: '2026-11-10' })],
      register: [controle({ eind: '2026-11-12', drempel: anders })],
    });
    expect(violations).toHaveLength(1);
    expect(violations[0]?.message).toContain(ANDERE_DREMPEL);
    expect(tekst(violations)).not.toContain('end date later than on the merge-base');
  });

  test('schaduwmodus/AC-16: the same threshold and the same end with aangepast 0 gives nothing', async () => {
    expect(await register({ basis: [controle()], register: [controle()] })).toEqual([]);
  });
});

describe('schaduw-register: the spec must be normalized (B-8)', { timeout: 60_000 }, () => {
  const extra = {
    extraBestanden: { 'docs/template/adr/0106-schaduwmodus-met-tijdgrens.md': '# ADR 0106\n' },
    extraMappen: ['docs/template/specs/sub'],
  };

  test.each([
    'docs/template/specs/../adr/0106-schaduwmodus-met-tijdgrens.md',
    'docs/template/specs/./x.md',
    'docs/template/specs//x.md',
    'docs/template/specs/sub',
  ])('schaduwmodus/AC-17: spec %s reports that the file does not exist', async (spec) => {
    const violations = await register({ ...extra, register: [controle({ spec })] });
    expect(tekst(violations)).toContain(`proef: spec ${spec} does not exist`);
  });

  test('schaduwmodus/AC-17: the normalized spec docs/template/specs/x.md is green', async () => {
    expect(await register({ ...extra, register: [controle({ spec: 'docs/template/specs/x.md' })] })).toEqual([]);
  });
});
