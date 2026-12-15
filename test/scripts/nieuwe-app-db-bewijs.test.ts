import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import {
  MIGRATIES,
  draai,
  git,
  leesResultaat,
  maakFixture,
  psqlLog,
  ruimOp,
  stapStatus,
  type Fixture,
} from './nieuwe-app-kit.ts';

// Tests for `db-bewijs` of scripts/kit/nieuwe-app.mjs (spec nieuwe-app-script, AC-11), written before the build. The
// psql stub (nieuwe-app-kit.ts) gives per assertion the output of playbook 8, with the command tags and the error
// message of the real psql, and logs per call port, user and sql.
afterEach(ruimOp);

const STAPPEN = [
  'migraties',
  'schemas',
  'geen-superuser',
  'api-zonder-rol',
  'rol-zonder-gebruiker',
  'rolwissel-lokaal',
];

interface Poortenbestand {
  uitslag?: 'ok' | 'fout';
  dryRun?: boolean;
  /** `huidig` (default): the HEAD of the fixture repo, so fresh; `oud`: another sha. */
  head?: 'huidig' | 'oud';
}

function schrijfPoortenbestand(fx: Fixture, pg: number, opties: Poortenbestand = {}): void {
  const map = path.join(fx.repo, '.template');
  mkdirSync(map, { recursive: true });
  writeFileSync(
    path.join(map, 'nieuwe-app-poorten.json'),
    JSON.stringify({
      schema: 1,
      commando: 'poorten',
      tijd: new Date().toISOString(),
      head: opties.head === 'oud' ? '0'.repeat(40) : git(fx.repo, 'rev-parse', 'HEAD'),
      dryRun: opties.dryRun ?? false,
      uitslag: opties.uitslag ?? 'ok',
      stappen: [],
      gegevens: { pg, mailUi: pg + 2, smtp: pg + 3, api: 8787, web: 5173, origin: 'http://localhost:5173' },
    }),
  );
}

describe('nieuwe-app-script/AC-11: db-bewijs', () => {
  test('nieuwe-app-script/AC-11 with --pg 54332 the six steps are ok and every psql call uses port 54332', () => {
    const fx = maakFixture();
    const r = draai(fx, ['db-bewijs', '--pg', '54332']);
    expect(r.status, r.uit).toBe(0);
    const resultaat = leesResultaat(fx.repo, 'db-bewijs');
    expect(resultaat.stappen.map((s) => s.id)).toStrictEqual(STAPPEN);
    for (const id of STAPPEN) expect(stapStatus(resultaat, id), id).toBe('ok');
    const aanroepen = psqlLog(fx);
    expect(aanroepen.length).toBeGreaterThanOrEqual(STAPPEN.length);
    for (const aanroep of aanroepen) expect(aanroep.poort, aanroep.sql).toBe('54332');
  });

  test('nieuwe-app-script/AC-11 the users come from .env.example: app_migrator for migrations and role, api_user for the rest', () => {
    const fx = maakFixture();
    draai(fx, ['db-bewijs', '--pg', '54332']);
    const per = (deel: string): string[] => [
      ...new Set(
        psqlLog(fx)
          .filter((a) => a.sql.toLowerCase().includes(deel))
          .map((a) => a.gebruiker),
      ),
    ];
    expect(per('schema_migrations')).toStrictEqual(['app_migrator']);
    expect(per('rolsuper')).toStrictEqual(['app_migrator']);
    expect(per('string_agg')).toStrictEqual(['app_migrator']);
    expect(per('current_user_id')).toStrictEqual(['api_user']);
    expect(per('set local role')).toStrictEqual(['api_user']);
  });

  test('nieuwe-app-script/AC-11 the number of applied migrations is compared with db/migrations/*.sql', () => {
    const ok = maakFixture({ migraties: MIGRATIES });
    expect(draai(ok, ['db-bewijs', '--pg', '54332']).status).toBe(0);
    const afwijkend = maakFixture({ migraties: MIGRATIES - 1 });
    const r = draai(afwijkend, ['db-bewijs', '--pg', '54332']);
    expect(r.status, r.uit).toBe(1);
    const resultaat = leesResultaat(afwijkend.repo, 'db-bewijs');
    expect(stapStatus(resultaat, 'migraties')).toBe('fout');
    for (const id of STAPPEN.filter((s) => s !== 'migraties')) expect(stapStatus(resultaat, id), id).toBe('ok');
  });

  test('nieuwe-app-script/AC-11 if the stub gives t at geen-superuser, that step is fout and the exit code 1', () => {
    const fx = maakFixture();
    const r = draai(fx, ['db-bewijs', '--pg', '54332'], { env: { STUB_SUPERUSER: 't' } });
    expect(r.status, r.uit).toBe(1);
    const resultaat = leesResultaat(fx.repo, 'db-bewijs');
    expect(resultaat.uitslag).toBe('fout');
    expect(stapStatus(resultaat, 'geen-superuser')).toBe('fout');
    expect(resultaat.stappen.find((s) => s.id === 'geen-superuser')?.herstel).not.toBeNull();
    for (const id of STAPPEN.filter((s) => s !== 'geen-superuser')) expect(stapStatus(resultaat, id), id).toBe('ok');
    expect(r.stdout).toMatch(/^✗ nieuwe-app db-bewijs: 1 error\(s\) → \.template\/nieuwe-app-db-bewijs\.json$/m);
  });

  test('nieuwe-app-script/AC-11 if the schemas are missing, only that step is fout', () => {
    const fx = maakFixture();
    const r = draai(fx, ['db-bewijs', '--pg', '54332'], { env: { STUB_SCHEMAS: 'app,tap' } });
    expect(r.status).toBe(1);
    expect(stapStatus(leesResultaat(fx.repo, 'db-bewijs'), 'schemas')).toBe('fout');
  });

  test('nieuwe-app-script/AC-11 without --pg it uses the port from .template/nieuwe-app-poorten.json', () => {
    const fx = maakFixture();
    schrijfPoortenbestand(fx, 54332);
    const r = draai(fx, ['db-bewijs']);
    expect(r.status, r.uit).toBe(0);
    for (const aanroep of psqlLog(fx)) expect(aanroep.poort).toBe('54332');
  });

  const ONBETROUWBAAR: { naam: string; opties: Poortenbestand }[] = [
    { naam: 'a failed outcome', opties: { uitslag: 'fout' } },
    { naam: 'a dry run', opties: { dryRun: true } },
    { naam: 'a head other than HEAD', opties: { head: 'oud' } },
  ];
  test.each(ONBETROUWBAAR)(
    'nieuwe-app-script/AC-11 a ports file with $naam does not count: ✗ PG port unknown, no psql call',
    ({ opties }) => {
      const fx = maakFixture();
      schrijfPoortenbestand(fx, 54999, opties);
      const r = draai(fx, ['db-bewijs']);
      expect(r.status, r.uit).toBe(1);
      expect(r.stdout).toContain('✗ PG port unknown');
      expect(r.stdout).toContain('→ first poorten, or pass --pg <port>');
      expect(psqlLog(fx), 'the port from the untrusted file is not used').toStrictEqual([]);
      expect(leesResultaat(fx.repo, 'db-bewijs').uitslag).toBe('fout');
    },
  );

  test('nieuwe-app-script/AC-11 an untrusted ports file gives way to --pg', () => {
    const fx = maakFixture();
    schrijfPoortenbestand(fx, 54999, { uitslag: 'fout' });
    const r = draai(fx, ['db-bewijs', '--pg', '54332']);
    expect(r.status, r.uit).toBe(0);
    for (const aanroep of psqlLog(fx)) expect(aanroep.poort).toBe('54332');
  });

  test('nieuwe-app-script/AC-11 --pg comes before the ports file', () => {
    const fx = maakFixture();
    schrijfPoortenbestand(fx, 54322);
    const r = draai(fx, ['db-bewijs', '--pg', '54332']);
    expect(r.status, r.uit).toBe(0);
    for (const aanroep of psqlLog(fx)) expect(aanroep.poort).toBe('54332');
  });

  test('nieuwe-app-script/AC-11 without --pg and without a ports file: ✗ PG port unknown, and .env.local is not opened', () => {
    const fx = maakFixture();
    const envLocal = path.join(fx.repo, '.env.local');
    writeFileSync(envLocal, 'PG_PORT=54332\n');
    chmodSync(envLocal, 0o000);
    const r = draai(fx, ['db-bewijs']);
    expect(r.status, r.uit).toBe(1);
    expect(r.stdout).toContain('✗ PG port unknown');
    expect(r.stdout).toContain('→ first poorten, or pass --pg <port>');
    expect(r.uit, 'no access error from an opened .env.local').not.toContain('EACCES');
    expect(psqlLog(fx)).toStrictEqual([]);
    expect(leesResultaat(fx.repo, 'db-bewijs').uitslag).toBe('fout');
  });

  test('nieuwe-app-script/AC-11 a readable .env.local with PG_PORT does not count as the source of the port', () => {
    const fx = maakFixture();
    writeFileSync(path.join(fx.repo, '.env.local'), 'PG_PORT=54332\n');
    const r = draai(fx, ['db-bewijs']);
    expect(r.status, r.uit).toBe(1);
    expect(r.stdout).toContain('✗ PG port unknown');
    expect(psqlLog(fx)).toStrictEqual([]);
  });

  test('nieuwe-app-script/AC-11 an invalid --pg gives exit code 2', () => {
    const fx = maakFixture();
    for (const waarde of ['abc', '0', '70000']) {
      const r = draai(fx, ['db-bewijs', '--pg', waarde]);
      expect(r.status, `--pg ${waarde}: ${r.uit}`).toBe(2);
    }
    expect(psqlLog(fx)).toStrictEqual([]);
  });
});
