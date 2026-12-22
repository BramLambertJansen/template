import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { STANDAARD_POORTEN, isVrij } from '../../scripts/poorten.mjs';
import { ENV_EXAMPLE, ROOT, SCRIPT, luister, ruimOp, tijdelijk, vrijePoort } from './nieuwe-app-kit.ts';

// Tests for the port check of scripts/dev.mjs (spec nieuwe-app-script, AC-14), written before the build. The fake
// `docker` on PATH logs every call; `docker info` succeeds, `docker compose …` fails so that a run that passes the
// port check stops at once. Real listeners in the test process; the IPv6 cases
// also with an injected bind function (poorten.mjs).
// We test the default ports of the stack with NIEUWE_APP_BEZETTE_POORTEN: real listeners on them race with other
// test files that briefly occupy the same ports (lesson #856).
afterEach(ruimOp);
const DEV = path.join(ROOT, 'scripts/dev.mjs');
const POORTEN = path.join(ROOT, 'scripts/poorten.mjs');
const GUARD = path.join(ROOT, 'scripts/db/database-guard.mjs');

function fixture(envLocal: string | null): { root: string; log: string } {
  expect(existsSync(POORTEN), 'scripts/poorten.mjs exists: dev.mjs imports its isVrij function').toBe(true);
  const root = tijdelijk('dev-');
  mkdirSync(path.join(root, 'scripts/db'), { recursive: true });
  mkdirSync(path.join(root, 'bin'));
  cpSync(DEV, path.join(root, 'scripts/dev.mjs'));
  cpSync(POORTEN, path.join(root, 'scripts/poorten.mjs'));
  cpSync(GUARD, path.join(root, 'scripts/db/database-guard.mjs'));
  writeFileSync(path.join(root, '.env.example'), ENV_EXAMPLE);
  if (envLocal !== null) writeFileSync(path.join(root, '.env.local'), envLocal);
  const log = path.join(root, 'docker.log');
  writeFileSync(log, '');
  writeFileSync(
    path.join(root, 'bin/docker'),
    '#!/bin/bash\nprintf "%s\\n" "$1" >> "$STUB_LOG"\nif [[ "$1" == info ]]; then exit 0; fi\nexit 1\n',
  );
  chmodSync(path.join(root, 'bin/docker'), 0o755);
  return { root, log };
}

/**
 * `bezet`: sets NIEUWE_APP_BEZETTE_POORTEN, so that dev.mjs sees only those ports as occupied and not what runs on the
 * host (another stack, the database of check:new-resource in CI, or a parallel test that briefly holds a default port).
 */
function draai(root: string, log: string, bezet?: number[]) {
  const testBind = bezet === undefined ? {} : { NIEUWE_APP_BEZETTE_POORTEN: bezet.join(',') };
  const r = spawnSync(process.execPath, ['scripts/dev.mjs'], {
    cwd: root,
    encoding: 'utf8',
    timeout: 20_000,
    env: { PATH: path.join(root, 'bin'), HOME: root, STUB_LOG: log, ...testBind },
  });
  return { status: r.status, uit: `${r.stdout}\n${r.stderr}`, docker: readFileSync(log, 'utf8') };
}

function envMet(api: number, web: number): string {
  return ENV_EXAMPLE.replace(/^API_PORT=.*$/m, `API_PORT=${String(api)}`).replace(
    /^WEB_PORT=.*$/m,
    `WEB_PORT=${String(web)}`,
  );
}

describe('nieuwe-app-script/AC-14: dev.mjs checks API_PORT and WEB_PORT before docker compose', () => {
  test.each([
    { sleutel: 'WEB_PORT', bezet: 'web' },
    { sleutel: 'API_PORT', bezet: 'api' },
  ])(
    'nieuwe-app-script/AC-14 an occupied $sleutel stops with exit 1 and the message, before docker compose',
    async ({ sleutel, bezet }) => {
      const [bezettePoort, vrij] = [await vrijePoort(), await vrijePoort()];
      expect(await luister(bezettePoort, '127.0.0.1')).toBe(true);
      const { root, log } = fixture(bezet === 'web' ? envMet(vrij, bezettePoort) : envMet(bezettePoort, vrij));
      const r = draai(root, log);
      expect(r.status, r.uit).toBe(1);
      expect(r.uit).toContain(`✗ port ${String(bezettePoort)} (${sleutel}) is in use`);
      expect(r.uit).toContain(
        '→ stop the other pnpm dev, or choose ports with node scripts/kit/nieuwe-app.mjs poorten',
      );
      expect(r.docker, 'no docker compose call').not.toContain('compose');
    },
  );

  test('nieuwe-app-script/AC-14 a listener only on [::1] counts as occupied (if the machine has IPv6)', async () => {
    const poort = await vrijePoort();
    const metIpv6 = await luister(poort, '::1');
    if (!metIpv6) {
      // No IPv6 on this machine: then the injected bind function proves the same rule of the free function in poorten.mjs.
      const bind = (p: number, host: string): Promise<boolean> => Promise.resolve(!(p === poort && host === '::1'));
      expect(await isVrij(poort, { bind, ipv6: true })).toBe(false);
      return;
    }
    const { root, log } = fixture(envMet(await vrijePoort(), poort));
    const r = draai(root, log);
    expect(r.status, r.uit).toBe(1);
    expect(r.uit).toContain(`✗ port ${String(poort)} (WEB_PORT) is in use`);
    expect(r.docker).not.toContain('compose');
  });

  test('nieuwe-app-script/AC-14 WEB_PORT in .env.local on a free port does not stop at the port check, even if 5173 is occupied', async () => {
    await luister(5173, '127.0.0.1');
    const { root, log } = fixture(envMet(await vrijePoort(), await vrijePoort()));
    const r = draai(root, log);
    expect(r.uit, 'the port check uses WEB_PORT from .env.local, not 5173').not.toContain('is in use');
    expect(r.docker, 'it reaches docker compose').toContain('compose');
  });

  test('nieuwe-app-script/AC-14 dev.mjs reads only API_PORT and WEB_PORT from .env.local and falls back to 8787 and 5173', async () => {
    const zonderApi = envMet(8787, await vrijePoort())
      .split('\n')
      .filter((regel) => !regel.startsWith('API_PORT='))
      .join('\n');
    // Whether the listener succeeds or 8787 was already occupied: afterwards 8787 is occupied.
    await luister(8787, '127.0.0.1');
    const { root, log } = fixture(zonderApi);
    const r = draai(root, log);
    expect(r.status, r.uit).toBe(1);
    expect(r.uit).toContain('✗ port 8787 (API_PORT) is in use');
    expect(r.docker, 'no docker compose call').not.toContain('compose');
  });

  // Choice on the non-blocking point of the spec review (AC-16, header line of .env.example): scripts/dev.mjs keeps
  // copying a missing .env.local from .env.example (default ports, today's behaviour); the header line says so. But it
  // checks the default ports first and only copies after that: with an occupied default port .env.local stays
  // absent, so that `nieuwe-app.mjs
  // poorten --env` (the repair line of the message) can choose another set instead of recording the occupied ports.
  test('nieuwe-app-script/AC-14 a missing .env.local is made from .env.example if the default ports are free', () => {
    const { root, log } = fixture(null);
    const r = draai(root, log, []);
    expect(readFileSync(path.join(root, '.env.local'), 'utf8')).toBe(ENV_EXAMPLE);
    expect(r.docker).toContain('compose');
  });

  test('nieuwe-app-script/AC-14 without .env.local and with an occupied default port dev.mjs stops and does not create .env.local', () => {
    const { root, log } = fixture(null);
    // Only 5173 occupied: a real listener here would make an own pnpm dev on 8787 report first (#856).
    const r = draai(root, log, [5173]);
    expect(r.status, r.uit).toBe(1);
    expect(r.uit).toContain('✗ port 5173 (WEB_PORT) is in use');
    expect(r.docker, 'no docker compose call').not.toContain('compose');
    expect(existsSync(path.join(root, '.env.local')), 'the occupied ports are not recorded in .env.local').toBe(false);
  });

  // Without .env.local dev.mjs also checks the default ports of the stack (Postgres, Mailpit): the stack of another app
  // keeps running after its pnpm dev, and a copy of .env.example would record its ports.
  test.for([
    { sleutel: 'PG_PORT', veld: 'pg' },
    { sleutel: 'MAIL_UI_PORT', veld: 'mailUi' },
    { sleutel: 'SMTP_PORT', veld: 'smtp' },
  ] as const)(
    'nieuwe-app-script/AC-14 without .env.local and with an occupied $sleutel default port dev.mjs stops with message and repair line',
    ({ sleutel, veld }) => {
      const poort = STANDAARD_POORTEN[veld];
      const { root, log } = fixture(null);
      const r = draai(root, log, [poort]);
      expect(r.status, r.uit).toBe(1);
      expect(r.uit).toContain(`✗ port ${String(poort)} (${sleutel}) is in use and .env.local is missing`);
      expect(r.uit).toContain('poorten --env');
      expect(r.docker, 'no docker compose call').not.toContain('compose');
      expect(readdirSync(root), 'the occupied port is not recorded in .env.local').not.toContain('.env.local');
    },
  );

  test('nieuwe-app-script/AC-14 dev.mjs imports the isVrij function from poorten.mjs and has no listener of its own', () => {
    const bron = readFileSync(DEV, 'utf8');
    expect(bron).toMatch(/import\s*\{[^}]*\bisVrij\b[^}]*\}\s*from\s*'\.\/poorten\.mjs'/);
    expect(bron).not.toContain('.listen(');
    expect(bron).not.toContain('createServer');
  });

  test('nieuwe-app-script/AC-14 importing nieuwe-app.mjs does not start the CLI and writes nothing', () => {
    expect(existsSync(SCRIPT), 'scripts/kit/nieuwe-app.mjs exists').toBe(true);
    const root = tijdelijk('dev-import-');
    const r = spawnSync(
      process.execPath,
      ['--input-type=module', '-e', `await import(${JSON.stringify(SCRIPT)}); console.log('done')`],
      { cwd: root, encoding: 'utf8', timeout: 20_000, env: { PATH: '/nonexistent', HOME: root } },
    );
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe('done');
    expect(existsSync(path.join(root, '.template'))).toBe(false);
  });
});
