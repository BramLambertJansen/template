import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import {
  MIGRATIONS,
  runApp,
  git,
  readResult,
  makeFixture,
  psqlLog,
  cleanUp,
  stepStatus,
  type Fixture,
} from './nieuwe-app-kit.ts';

// Tests for `db-bewijs` of scripts/kit/nieuwe-app.mjs (spec nieuwe-app-script, AC-11), written before the build. The
// psql stub (nieuwe-app-kit.ts) gives per assertion the output of playbook 8, with the command tags and the error
// message of the real psql, and logs per call port, user and sql.
afterEach(cleanUp);

const STEPS = ['migraties', 'schemas', 'geen-superuser', 'api-zonder-rol', 'rol-zonder-gebruiker', 'rolwissel-lokaal'];

interface PortsFile {
  uitslag?: 'ok' | 'fout';
  dryRun?: boolean;
  /** `huidig` (default): the HEAD of the fixture repo, so fresh; `oud`: another sha. */
  head?: 'huidig' | 'oud';
}

function writePortsFile(fx: Fixture, pg: number, options: PortsFile = {}): void {
  const map = path.join(fx.repo, '.template');
  mkdirSync(map, { recursive: true });
  writeFileSync(
    path.join(map, 'nieuwe-app-poorten.json'),
    JSON.stringify({
      schema: 1,
      commando: 'poorten',
      tijd: new Date().toISOString(),
      head: options.head === 'oud' ? '0'.repeat(40) : git(fx.repo, 'rev-parse', 'HEAD'),
      dryRun: options.dryRun ?? false,
      uitslag: options.uitslag ?? 'ok',
      stappen: [],
      gegevens: { pg, mailUi: pg + 2, smtp: pg + 3, api: 8787, web: 5173, origin: 'http://localhost:5173' },
    }),
  );
}

describe('nieuwe-app-script/AC-11: db-bewijs', () => {
  test('nieuwe-app-script/AC-11 with --pg 54332 the six steps are ok and every psql call uses port 54332', () => {
    const fx = makeFixture();
    const r = runApp(fx, ['db-bewijs', '--pg', '54332']);
    expect(r.status, r.out).toBe(0);
    const result = readResult(fx.repo, 'db-bewijs');
    expect(result.stappen.map((s) => s.id)).toStrictEqual(STEPS);
    for (const id of STEPS) expect(stepStatus(result, id), id).toBe('ok');
    const calls = psqlLog(fx);
    expect(calls.length).toBeGreaterThanOrEqual(STEPS.length);
    for (const call of calls) expect(call.poort, call.sql).toBe('54332');
  });

  test('nieuwe-app-script/AC-11 the users come from .env.example: app_migrator for migrations and role, api_user for the rest', () => {
    const fx = makeFixture();
    runApp(fx, ['db-bewijs', '--pg', '54332']);
    const per = (part: string): string[] => [
      ...new Set(
        psqlLog(fx)
          .filter((a) => a.sql.toLowerCase().includes(part))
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
    const ok = makeFixture({ migraties: MIGRATIONS });
    expect(runApp(ok, ['db-bewijs', '--pg', '54332']).status).toBe(0);
    const deviating = makeFixture({ migraties: MIGRATIONS - 1 });
    const r = runApp(deviating, ['db-bewijs', '--pg', '54332']);
    expect(r.status, r.out).toBe(1);
    const result = readResult(deviating.repo, 'db-bewijs');
    expect(stepStatus(result, 'migraties')).toBe('fout');
    for (const id of STEPS.filter((s) => s !== 'migraties')) expect(stepStatus(result, id), id).toBe('ok');
  });

  test('nieuwe-app-script/AC-11 if the stub gives t at geen-superuser, that step is fout and the exit code 1', () => {
    const fx = makeFixture();
    const r = runApp(fx, ['db-bewijs', '--pg', '54332'], { env: { STUB_SUPERUSER: 't' } });
    expect(r.status, r.out).toBe(1);
    const result = readResult(fx.repo, 'db-bewijs');
    expect(result.uitslag).toBe('fout');
    expect(stepStatus(result, 'geen-superuser')).toBe('fout');
    expect(result.stappen.find((s) => s.id === 'geen-superuser')?.herstel).not.toBeNull();
    for (const id of STEPS.filter((s) => s !== 'geen-superuser')) expect(stepStatus(result, id), id).toBe('ok');
    expect(r.stdout).toMatch(/^✗ nieuwe-app db-bewijs: 1 error\(s\) → \.template\/nieuwe-app-db-bewijs\.json$/m);
  });

  test('nieuwe-app-script/AC-11 if the schemas are missing, only that step is fout', () => {
    const fx = makeFixture();
    const r = runApp(fx, ['db-bewijs', '--pg', '54332'], { env: { STUB_SCHEMAS: 'app,tap' } });
    expect(r.status).toBe(1);
    expect(stepStatus(readResult(fx.repo, 'db-bewijs'), 'schemas')).toBe('fout');
  });

  test('nieuwe-app-script/AC-11 without --pg it uses the port from .template/nieuwe-app-poorten.json', () => {
    const fx = makeFixture();
    writePortsFile(fx, 54332);
    const r = runApp(fx, ['db-bewijs']);
    expect(r.status, r.out).toBe(0);
    for (const call of psqlLog(fx)) expect(call.poort).toBe('54332');
  });

  const UNRELIABLE: { name: string; options: PortsFile }[] = [
    { name: 'a failed outcome', options: { uitslag: 'fout' } },
    { name: 'a dry run', options: { dryRun: true } },
    { name: 'a head other than HEAD', options: { head: 'oud' } },
  ];
  test.each(UNRELIABLE)(
    'nieuwe-app-script/AC-11 a ports file with $naam does not count: ✗ PG port unknown, no psql call',
    ({ options }) => {
      const fx = makeFixture();
      writePortsFile(fx, 54999, options);
      const r = runApp(fx, ['db-bewijs']);
      expect(r.status, r.out).toBe(1);
      expect(r.stdout).toContain('✗ PG port unknown');
      expect(r.stdout).toContain('→ first poorten, or pass --pg <port>');
      expect(psqlLog(fx), 'the port from the untrusted file is not used').toStrictEqual([]);
      expect(readResult(fx.repo, 'db-bewijs').uitslag).toBe('fout');
    },
  );

  test('nieuwe-app-script/AC-11 an untrusted ports file gives way to --pg', () => {
    const fx = makeFixture();
    writePortsFile(fx, 54999, { uitslag: 'fout' });
    const r = runApp(fx, ['db-bewijs', '--pg', '54332']);
    expect(r.status, r.out).toBe(0);
    for (const call of psqlLog(fx)) expect(call.poort).toBe('54332');
  });

  test('nieuwe-app-script/AC-11 --pg comes before the ports file', () => {
    const fx = makeFixture();
    writePortsFile(fx, 54322);
    const r = runApp(fx, ['db-bewijs', '--pg', '54332']);
    expect(r.status, r.out).toBe(0);
    for (const call of psqlLog(fx)) expect(call.poort).toBe('54332');
  });

  test('nieuwe-app-script/AC-11 without --pg and without a ports file: ✗ PG port unknown, and .env.local is not opened', () => {
    const fx = makeFixture();
    const envLocal = path.join(fx.repo, '.env.local');
    writeFileSync(envLocal, 'PG_PORT=54332\n');
    chmodSync(envLocal, 0o000);
    const r = runApp(fx, ['db-bewijs']);
    expect(r.status, r.out).toBe(1);
    expect(r.stdout).toContain('✗ PG port unknown');
    expect(r.stdout).toContain('→ first poorten, or pass --pg <port>');
    expect(r.out, 'no access error from an opened .env.local').not.toContain('EACCES');
    expect(psqlLog(fx)).toStrictEqual([]);
    expect(readResult(fx.repo, 'db-bewijs').uitslag).toBe('fout');
  });

  test('nieuwe-app-script/AC-11 a readable .env.local with PG_PORT does not count as the source of the port', () => {
    const fx = makeFixture();
    writeFileSync(path.join(fx.repo, '.env.local'), 'PG_PORT=54332\n');
    const r = runApp(fx, ['db-bewijs']);
    expect(r.status, r.out).toBe(1);
    expect(r.stdout).toContain('✗ PG port unknown');
    expect(psqlLog(fx)).toStrictEqual([]);
  });

  test('nieuwe-app-script/AC-11 an invalid --pg gives exit code 2', () => {
    const fx = makeFixture();
    for (const value of ['abc', '0', '70000']) {
      const r = runApp(fx, ['db-bewijs', '--pg', value]);
      expect(r.status, `--pg ${value}: ${r.out}`).toBe(2);
    }
    expect(psqlLog(fx)).toStrictEqual([]);
  });
});
