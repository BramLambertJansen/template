import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
import {
  GATES_APP,
  RATCHET,
  ROOT,
  controle,
  echteRegisterRijen,
  echteRegisterSpecs,
  laad,
  maakRepo,
  ratchet,
  ruimOp,
  tekst,
  type Uitvoerders,
} from './schaduw-kit';

// Spec schaduwmodus (docs/template/specs/schaduwmodus.md), AC-5 to AC-9 and AC-13: the channel `schaduw-termijn`, the
// messages and the executors. The date is the committer date of HEAD, never the clock. Tests before the build.
afterEach(ruimOp);

const EIND = '2026-12-01';
const REGEL = controle({ start: '2026-11-20', eind: EIND });
const AFGELOPEN = `the shadow period expired on ${EIND} (commit date HEAD 2026-12-02); put the decision forward: hard, adjusted or removed (ADR 0106 point 6)`;
const NIET_VOLLEDIG = 'did not run completely; a check in shadow always runs, never as a skip (ADR 0106 point 4)';

describe('schaduw-termijn: after the end date', { timeout: 60_000 }, () => {
  test('schaduwmodus/AC-5: pnpm ratchet is red with exit code 1 when the commit date lies after eind', () => {
    const dir = maakRepo({ register: [REGEL], datum: '2026-12-02T12:00:00Z' });
    const r = ratchet(dir);
    expect(r.stderr).toContain('✗ schaduw-termijn: proef');
    expect(r.stderr).toContain(AFGELOPEN);
    expect(r.status).toBe(1);
  });

  test('schaduwmodus/AC-5: the violation has key <naam> and the message from the spec', async () => {
    const { termijnViolations } = await laad();
    const violations = await termijnViolations(maakRepo({ register: [REGEL], datum: '2026-12-02T12:00:00Z' }), {});
    expect(violations).toEqual([{ key: 'proef', message: AFGELOPEN }]);
  });

  test('schaduwmodus/AC-5: the date is the committer date (its time zone), not UTC and not the clock', async () => {
    const { termijnViolations } = await laad();
    // 2026-12-01T22:30Z is still the end date in UTC, but the committer in +02:00 is already on 2026-12-02.
    const laat = await termijnViolations(maakRepo({ register: [REGEL], datum: '2026-12-02T00:30:00+02:00' }), {});
    expect(laat.map((violation) => violation.key)).toEqual(['proef']);
    // 2026-12-02T04:30Z is past the end date in UTC, but the committer in -05:00 is still on 2026-12-01.
    const vroeg = await termijnViolations(maakRepo({ register: [REGEL], datum: '2026-12-01T23:30:00-05:00' }), {});
    expect(vroeg).toEqual([]);
  });

  test('schaduwmodus/AC-5: a commit date before eind is green, even when the clock is already past eind', async () => {
    const { termijnViolations } = await laad();
    const verlopen = controle({ start: '2026-11-01', eind: '2026-11-10' });
    expect(await termijnViolations(maakRepo({ register: [verlopen], datum: '2026-11-05T12:00:00Z' }), {})).toEqual([]);
  });

  test('schaduwmodus/AC-5: an empty repo without a commit is red with "geen commitdatum van HEAD"', async () => {
    const { termijnViolations } = await laad();
    const dir = mkdtempSync(path.join(tmpdir(), 'shadow-empty-'));
    writeFileSync(path.join(dir, 'x'), '');
    spawnSync('git', ['init', '-q'], { cwd: dir });
    spawnSync('mkdir', ['-p', '.claude', '.kit'], { cwd: dir });
    writeFileSync(path.join(dir, '.claude/gates.json'), JSON.stringify({ onderhoud: { repository: 'a/b' } }));
    writeFileSync(path.join(dir, '.kit/schaduw.json'), '[]\n');
    expect(tekst(await termijnViolations(dir, {}))).toContain('geen commitdatum van HEAD');
  });
});

describe('schaduw-termijn: the warning three days before eind', { timeout: 60_000 }, () => {
  test('schaduwmodus/AC-6: at commit date 2026-11-28 "expires on 2026-12-01 (3 days left)" is in the messages, exit 0', () => {
    // GEWIJZIGD (english-conversion-tools/AC-8): the fixture carries the repo's real register rows (real runner check-language).
    const r = ratchet(
      maakRepo({
        register: [REGEL, ...echteRegisterRijen()],
        extraBestanden: echteRegisterSpecs(),
        datum: '2026-11-28T12:00:00Z',
      }),
    );
    expect(r.stdout).toContain(
      `schaduw-termijn: proef expires on ${EIND} (3 days left); put the decision forward before that date`,
    );
    expect(r.status, r.stderr).toBe(0);
  });

  test('schaduwmodus/AC-6: at 2026-11-27 there is no message, on eind itself "0 days left" with exit 0', async () => {
    const { termijnMeldingen, termijnViolations } = await laad();
    expect(await termijnMeldingen(maakRepo({ register: [REGEL], datum: '2026-11-27T12:00:00Z' }), {})).toEqual([]);
    const opEind = maakRepo({ register: [REGEL], datum: '2026-12-01T12:00:00Z' });
    expect(await termijnMeldingen(opEind, {})).toEqual([
      `proef expires on ${EIND} (0 days left); put the decision forward before that date`,
    ]);
    expect(await termijnViolations(opEind, {})).toEqual([]);
  });

  test('schaduwmodus/AC-6: termijnMeldingen gives the line without a prefix', async () => {
    const { termijnMeldingen } = await laad();
    const dir = maakRepo({ register: [REGEL], datum: '2026-11-29T12:00:00Z' });
    expect(await termijnMeldingen(dir, {})).toEqual([
      `proef expires on ${EIND} (2 days left); put the decision forward before that date`,
    ]);
  });
});

const uitvoerder = (uitkomst: unknown) => () => Promise.resolve(uitkomst);

describe('schaduw-termijn: executors', { timeout: 60_000 }, () => {
  test.each(['check', 'lintregel'])('schaduwmodus/AC-7: a %s without an executor is strictly red', async (soort) => {
    const { termijnViolations } = await laad();
    const dir = maakRepo({ register: [controle({ soort })], datum: '2026-11-05T12:00:00Z' });
    const violations = await termijnViolations(dir, {});
    expect(violations).toHaveLength(1);
    expect(tekst(violations)).toContain('proef: no executor proef in the directory schaduw of the ratchet');
  });

  test.each([
    ['skipped', { overgeslagen: 'reason' }],
    ['an empty outcome', {}],
    ['undefined', undefined],
    ['treffers as text', { treffers: 'x' }],
  ])('schaduwmodus/AC-7: a check with an executor that returns %s is red', async (_naam, uitkomst) => {
    const { termijnViolations } = await laad();
    const dir = maakRepo({ register: [controle({ soort: 'check' })] });
    const violations = await termijnViolations(dir, { proef: uitvoerder(uitkomst) });
    expect(violations).toHaveLength(1);
    expect(tekst(violations)).toContain(`proef: ${NIET_VOLLEDIG}`);
  });

  test('schaduwmodus/AC-7: a lint rule whose executor throws is red', async () => {
    const { termijnViolations } = await laad();
    const dir = maakRepo({ register: [controle({ soort: 'lintregel' })] });
    const kapot: Uitvoerders = { proef: () => Promise.reject(new Error('broken')) };
    const violations = await termijnViolations(dir, kapot);
    expect(violations).toHaveLength(1);
    expect(tekst(violations)).toContain(`proef: ${NIET_VOLLEDIG}`);
  });

  test('schaduwmodus/AC-7: an executor without a registry row is red with key schaduw:<naam>', async () => {
    const { termijnViolations } = await laad();
    const dir = maakRepo({ register: [] });
    const violations = await termijnViolations(dir, { spook: uitvoerder({ treffers: [] }) });
    expect(violations).toEqual([{ key: 'schaduw:spook', message: 'is not in .kit/schaduw.json' }]);
  });

  test('schaduwmodus/AC-7: a hook without an executor and a check without hits are not red', async () => {
    const { termijnViolations } = await laad();
    const hook = maakRepo({ register: [controle({ soort: 'hook' })] });
    expect(await termijnViolations(hook, {})).toEqual([]);
    const check = maakRepo({ register: [controle({ soort: 'check' })] });
    expect(await termijnViolations(check, { proef: uitvoerder({ treffers: [] }) })).toEqual([]);
  });

  test('schaduwmodus/AC-8: an executor with hits x gives the line "a: x" and runs once', async () => {
    const { termijnMeldingen, termijnViolations, trefferMeldingen } = await laad();
    const dir = maakRepo({ register: [controle({ naam: 'a', soort: 'check' })] });
    let aantal = 0;
    const uitvoerders: Uitvoerders = {
      a: () => {
        aantal += 1;
        return Promise.resolve({ treffers: ['x'] });
      },
    };
    expect(await termijnViolations(dir, uitvoerders)).toEqual([]);
    expect(await termijnMeldingen(dir, uitvoerders)).toEqual([]);
    expect(await trefferMeldingen(dir, uitvoerders)).toEqual(['a: x']);
    expect(aantal).toBe(1);
  });

  test('schaduwmodus/AC-8: in the ratchet exactly "schaduw: a: x" is in the messages, one run, no strict violation', () => {
    const dir = maakRepo({ register: [controle({ naam: 'a', soort: 'check' })] });
    const script = path.join(mkdtempSync(path.join(tmpdir(), 'shadow-wrap-')), 'wrap.mjs');
    writeFileSync(
      script,
      // GEWIJZIGD (english-conversion-tools/AC-8): clear the real runners, so the test still covers exactly one runner.
      `const m = await import(${JSON.stringify(pathToFileURL(RATCHET).href)});
let aantal = 0;
for (const echt of Object.keys(m.schaduw)) delete m.schaduw[echt];
m.schaduw.a = () => { aantal += 1; return Promise.resolve({ treffers: ['x'] }); };
const regels = [];
for (const naam of ['schaduw-termijn', 'schaduw'])
  for (const melding of await m.meldingen[naam]()) regels.push(naam + ': ' + melding);
const strikt = [];
for (const naam of ['schaduw-register', 'schaduw-termijn']) strikt.push(...(await m.strikt[naam]()));
console.log(JSON.stringify({ regels, strikt, aantal }));
`,
    );
    const r = spawnSync(process.execPath, [script], { cwd: dir, encoding: 'utf8', timeout: 60_000 });
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual({ regels: ['schaduw: a: x'], strikt: [], aantal: 1 });
  });
});

describe('schaduw-termijn: in an app', { timeout: 60_000 }, () => {
  test('schaduwmodus/AC-9: without onderhoud no violation, no message and the executors do not run', async () => {
    const { registerViolations, termijnViolations, termijnMeldingen, trefferMeldingen } = await laad();
    const ongeldig = { ...controle({ soort: 'check', eind: '2026-11-10' }), onzin: true };
    const dir = maakRepo({ gates: GATES_APP, register: [ongeldig], datum: '2026-12-05T12:00:00Z' });
    let aantal = 0;
    const uitvoerders: Uitvoerders = {
      proef: () => {
        aantal += 1;
        return Promise.resolve({ treffers: ['x'] });
      },
    };
    expect(await registerViolations(dir)).toEqual([]);
    expect(await termijnViolations(dir, uitvoerders)).toEqual([]);
    expect(await termijnMeldingen(dir, uitvoerders)).toEqual([]);
    expect(await trefferMeldingen(dir, uitvoerders)).toEqual([]);
    expect(aantal).toBe(0);
  });

  test('schaduwmodus/AC-9: an unreadable gates.json makes the term check throw, no silent green', async () => {
    const { termijnViolations } = await laad();
    const dir = maakRepo({ gates: '{ no json', register: [] });
    await expect(termijnViolations(dir, {})).rejects.toThrow();
  });
});

describe('schaduw-termijn: the repo after the build', { timeout: 60_000 }, () => {
  test('schaduwmodus/AC-13: strikt holds schaduw-register and schaduw-termijn and every check in .kit/schaduw.json has an executor', async () => {
    const ratchetModule: unknown = await import(pathToFileURL(RATCHET).href);
    const strikt: unknown =
      typeof ratchetModule === 'object' && ratchetModule !== null ? Reflect.get(ratchetModule, 'strikt') : undefined;
    expect(typeof strikt === 'object' && strikt !== null ? Object.keys(strikt) : []).toEqual(
      expect.arrayContaining(['schaduw-register', 'schaduw-termijn']),
    );
    const register = path.join(ROOT, '.kit/schaduw.json');
    expect(existsSync(register), '.kit/schaduw.json is missing').toBe(true);
    // GEWIJZIGD (english-conversion-tools/AC-8): the register is no longer empty by design; every row of soort check has a
    // runner in the ratchet's `schaduw` map and every runner has a row.
    const rijen = echteRegisterRijen();
    const uitvoerders: unknown =
      typeof ratchetModule === 'object' && ratchetModule !== null ? Reflect.get(ratchetModule, 'schaduw') : undefined;
    const runners = typeof uitvoerders === 'object' && uitvoerders !== null ? Object.keys(uitvoerders) : [];
    const checks = rijen.filter((rij) => rij['soort'] === 'check').map((rij) => rij['naam']);
    expect(new Set(checks)).toEqual(new Set(runners));
  });

  test('schaduwmodus/AC-13: a green ratchet ends with a line that also names schaduw-termijn after strict:', () => {
    // GEWIJZIGD (english-conversion-tools/AC-8): the fixture carries the repo's real register rows (real runner check-language).
    const r = ratchet(maakRepo({ register: echteRegisterRijen(), extraBestanden: echteRegisterSpecs() }));
    expect(r.status, r.stderr).toBe(0);
    const laatste = r.stdout.trim().split('\n').at(-1) ?? '';
    expect(laatste).toMatch(/^✓ ratchet: no new or fixed violations \(.+\); strict: .+$/);
    expect(laatste.split('; strict: ')[1]?.split(', ')).toEqual(
      expect.arrayContaining(['schaduw-termijn', 'schaduw-register']),
    );
  });
});

describe('schaduw-termijn: a duplicate name in the registry (B-10)', { timeout: 60_000 }, () => {
  test('schaduwmodus/AC-19: only the first row with that name counts for the term, the messages and the executor', async () => {
    const { registerViolations, termijnMeldingen, termijnViolations, trefferMeldingen } = await laad();
    const eerste = controle({ naam: 'a', soort: 'check', start: '2026-11-01', eind: '2026-11-07' });
    const tweede = controle({ naam: 'a', soort: 'check', start: '2026-10-20', eind: '2026-10-30' });
    const dir = maakRepo({ register: [eerste, tweede], datum: '2026-11-05T12:00:00Z' });
    const uitvoerders: Uitvoerders = { a: uitvoerder({ treffers: ['x'] }) };

    expect(await termijnMeldingen(dir, uitvoerders)).toEqual([
      'a expires on 2026-11-07 (2 days left); put the decision forward before that date',
    ]);
    expect(await trefferMeldingen(dir, uitvoerders)).toEqual(['a: x']);
    expect(await termijnViolations(dir, uitvoerders)).toEqual([]);
    expect(tekst(await registerViolations(dir))).toContain('a: is in the registry twice');
  });
});
