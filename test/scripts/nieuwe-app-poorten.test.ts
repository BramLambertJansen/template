import { chmodSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import {
  ENV_EXAMPLE,
  PLUS_TEN,
  ROOT,
  runApp,
  envLocalFor,
  given,
  git,
  loadModule,
  readResult,
  listen,
  makeFixture,
  psqlLog,
  cleanUp,
  writingGhCalls,
  stepStatus,
  freePort,
  type Bind,
  type Fixture,
} from './nieuwe-app-kit.ts';

// Tests for `poorten` of scripts/kit/nieuwe-app.mjs (spec nieuwe-app-script: AC-5 for poorten --env, AC-6, AC-7, AC-8
// and AC-18), written before the build. The port choice is also tested as a function with an injected bind function,
// so the IPv6 cases can fail on a machine without IPv6 too; besides that, real listeners in the test process.
afterEach(cleanUp);
const mod = await loadModule();

const KEYS = [
  'PG_PORT',
  'MAIL_UI_PORT',
  'SMTP_PORT',
  'API_PORT',
  'WEB_PORT',
  'DATABASE_URL',
  'AUTH_DATABASE_URL',
  'JOBS_DATABASE_URL',
  'MIGRATOR_DATABASE_URL',
  'SMTP_URL',
  'APP_ORIGIN',
  'AUTH_BASE_URL',
];
const URL_KEYS = ['DATABASE_URL', 'AUTH_DATABASE_URL', 'JOBS_DATABASE_URL', 'MIGRATOR_DATABASE_URL', 'SMTP_URL'];

/** A bind function that reports only the given (port, host) pairs as taken; without a host: every host. */
function occupied(paren: [number, string?][]): Bind {
  return (port, host) => Promise.resolve(!paren.some(([p, h]) => p === port && (h === undefined || h === host)));
}
const PLUS_NUL = { pg: 54322, mailUi: 54324, smtp: 54325, api: 8787, web: 5173 };

function writeEnv(fx: Fixture, content: string): string {
  const file = path.join(fx.repo, '.env.local');
  writeFileSync(file, content);
  return file;
}

function keyValues(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of text.split('\n')) {
    const m = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
    if (m !== null) out.set(m[1] ?? '', m[2] ?? '');
  }
  return out;
}

describe('nieuwe-app-script/AC-6: port choice', () => {
  test('nieuwe-app-script/AC-6 with 54324 taken all five ports are base + 10 and the origin is http://localhost:5183', async () => {
    const set = await mod.choosePortSet({ bind: occupied([[54324]]), ipv6: false });
    expect(set).toStrictEqual(PLUS_TEN);
  });

  test('nieuwe-app-script/AC-6 without taken ports the port choice picks the default set (+0)', async () => {
    const set = await mod.choosePortSet({ bind: occupied([]), ipv6: false });
    expect(set).toStrictEqual({ ...PLUS_NUL, origin: 'http://localhost:5173' });
  });

  test('nieuwe-app-script/AC-6 the first free set counts on up to +90', async () => {
    const occupiedWeb = [5173, 5183, 5193].map((p): [number] => [p]);
    const set = await mod.choosePortSet({ bind: occupied(occupiedWeb), ipv6: false });
    expect(set?.web).toBe(5203);
    expect(set?.pg).toBe(54352);
    expect(set?.origin).toBe('http://localhost:5203');
  });

  test('nieuwe-app-script/AC-6 if all ten sets are taken, the port choice gives null', async () => {
    const allWeb = Array.from({ length: 10 }, (_empty, k): [number] => [5173 + 10 * k]);
    expect(await mod.choosePortSet({ bind: occupied(allWeb), ipv6: false })).toBeNull();
  });

  test('nieuwe-app-script/AC-6 a listener only on [::1]:5173 keeps ports +0 from being picked (IPv6)', async () => {
    const bind = occupied([[5173, '::1']]);
    const withIt = await mod.choosePortSet({ bind, ipv6: true });
    expect(withIt?.web, 'the IPv6 listener counts').toBe(5183);
    expect(await mod.isFree(5173, { bind, ipv6: true })).toBe(false);
    const without = await mod.choosePortSet({ bind, ipv6: false });
    expect(without?.web, 'without IPv6 on the machine ::1 does not count').toBe(5173);
  });

  test('nieuwe-app-script/AC-6 isVrij tries 127.0.0.1 and 0.0.0.0, and with IPv6 also ::1 and ::', async () => {
    const seen: string[] = [];
    const bind: Bind = (port, host) => {
      if (port === 5173) seen.push(host);
      return Promise.resolve(true);
    };
    expect(await mod.isFree(5173, { bind, ipv6: false })).toBe(true);
    expect([...seen].sort()).toStrictEqual(['0.0.0.0', '127.0.0.1']);
    seen.length = 0;
    expect(await mod.isFree(5173, { bind, ipv6: true })).toBe(true);
    expect([...seen].sort()).toStrictEqual(['0.0.0.0', '127.0.0.1', '::', '::1']);
  });

  test('nieuwe-app-script/AC-6 isVrij sees a real listener in the test process as taken', async () => {
    const port = await freePort();
    expect(await mod.isFree(port)).toBe(true);
    expect(await listen(port, '127.0.0.1')).toBe(true);
    expect(await mod.isFree(port)).toBe(false);
  });

  // With the real bind: which set is free after +0 depends on the host (a stack on +10 or +20, #856). The test
  // requires that the CLI sees the listener (not +0) and picks the same set as the real port choice in the test
  // process; exactly +10 is tested by the port choice with an injected bind above.
  test('nieuwe-app-script/AC-6 the CLI sees a real listener on 54324 and picks the same set as the real port choice', async () => {
    // Whether the listener succeeds or 54324 was already taken (the own stack on +0): afterwards it is taken. Do not
    // require that it succeeds, or the test fails precisely in the case of #856.
    await listen(54324, '127.0.0.1');
    const expected = await mod.choosePortSet();
    expect(expected, 'there is a free set on the host').not.toBeNull();
    expect(expected?.pg, 'the real port choice skips +0').not.toBe(54322);
    const fx = makeFixture();
    const r = runApp(fx, ['poorten']);
    expect(r.status, r.out).toBe(0);
    const result = readResult(fx.repo, 'poorten');
    for (const name of ['pg', 'mailUi', 'smtp', 'api', 'web', 'origin'] as const)
      expect(given(result, name), name).toBe(expected?.[name]);
    expect(readdirSync(fx.repo), 'without --env poorten writes nothing').not.toContain('.env.local');
  });

  test('nieuwe-app-script/AC-6 if all ten sets are taken, the CLI gives exit code 1 with the message and the recovery', async () => {
    for (let k = 0; k < 10; k++) await listen(5173 + 10 * k, '127.0.0.1');
    const fx = makeFixture();
    const r = runApp(fx, ['poorten']);
    expect(r.status, r.out).toBe(1);
    expect(r.stdout).toContain('✗ no free port set between +0 and +90');
    expect(r.stdout).toContain(
      '→ stop an old stack of this slug or ask the owner (docs/nieuwe-app.md, Fout → oorzaak)',
    );
    expect(readResult(fx.repo, 'poorten').uitslag).toBe('fout');
  });
});

describe('nieuwe-app-script/AC-7: poorten --env writes .env.local from .env.example', () => {
  const real = readFileSync(path.join(ROOT, '.env.example'), 'utf8');

  test.each([
    { source: 'the fixture .env.example', example: ENV_EXAMPLE },
    { source: 'the real .env.example of the template', example: real },
  ])(
    'nieuwe-app-script/AC-7 maakEnvLocal differs from $bron only in the keys of how it works item 6',
    ({ example }) => {
      const local = mod.makeEnvLocal(example, PLUS_TEN);
      expect(mod.ENV_KEYS, 'the script exports ENV_SLEUTELS').toStrictEqual(KEYS);
      const rest = (text: string): string[] =>
        text.split('\n').filter((line) => !KEYS.includes(line.split('=')[0] ?? ''));
      expect(rest(local), 'all other lines (comments, APP_ENV, AUTH_SECRET) are equal').toStrictEqual(rest(example));
      const old = keyValues(example);
      const fresh = keyValues(local);
      for (const [key, value] of old) if (!KEYS.includes(key)) expect(fresh.get(key), key).toBe(value);
      expect(fresh.get('PG_PORT')).toBe('54332');
      expect(fresh.get('MAIL_UI_PORT')).toBe('54334');
      expect(fresh.get('SMTP_PORT')).toBe('54335');
      expect(fresh.get('API_PORT')).toBe('8797');
      expect(fresh.get('WEB_PORT')).toBe('5183');
      expect(fresh.get('APP_ORIGIN')).toBe('http://localhost:5183');
      expect(fresh.get('AUTH_BASE_URL')).toBe('http://localhost:5183');
      const portOf: Record<string, string> = {
        DATABASE_URL: '54332',
        AUTH_DATABASE_URL: '54332',
        JOBS_DATABASE_URL: '54332',
        MIGRATOR_DATABASE_URL: '54332',
        SMTP_URL: '54335',
      };
      for (const key of URL_KEYS) {
        const a = new URL(old.get(key) ?? '');
        const b = new URL(fresh.get(key) ?? '');
        expect([b.protocol, b.hostname, b.username, b.password, b.pathname, b.search], key).toStrictEqual([
          a.protocol,
          a.hostname,
          a.username,
          a.password,
          a.pathname,
          a.search,
        ]);
        expect(b.port, key).toBe(portOf[key]);
      }
    },
  );

  test('nieuwe-app-script/AC-7 the CLI writes .env.local equal to the oracle for +10 and leaves .env.example in place', () => {
    const fx = makeFixture();
    const r = runApp(fx, ['poorten', '--env'], { env: { NIEUWE_APP_BEZETTE_POORTEN: '54324' } });
    expect(r.status, r.out).toBe(0);
    expect(readFileSync(path.join(fx.repo, '.env.local'), 'utf8')).toBe(envLocalFor(PLUS_TEN));
    expect(git(fx.repo, 'status', '--porcelain'), '.env.local is ignored, .env.example unchanged').toBe('');
    const result = readResult(fx.repo, 'poorten');
    expect(given(result, 'origin')).toBe('http://localhost:5183');
    expect(JSON.stringify(result), 'no content of .env.local in the result').not.toContain('local-demo-secret');
  });

  // Hermetic (#856): NIEUWE_APP_BEZETTE_POORTEN='' reports nothing as taken, even when something runs on the host. The
  // listener on 54322 mimics the own local stack; without the test variable the CLI would therefore pick +10.
  test('nieuwe-app-script/AC-7 without taken ports .env.local equals .env.example (default ports)', async () => {
    await listen(54322, '127.0.0.1');
    const fx = makeFixture();
    const r = runApp(fx, ['poorten', '--env'], { env: { NIEUWE_APP_BEZETTE_POORTEN: '' } });
    expect(r.status, r.out).toBe(0);
    const local = readFileSync(path.join(fx.repo, '.env.local'), 'utf8');
    const chose = readResult(fx.repo, 'poorten');
    expect(local).toBe(envLocalFor({ ...PLUS_NUL, origin: 'http://localhost:5173' }));
    expect(given(chose, 'pg')).toBe(54322);
  });
});

describe('nieuwe-app-script/AC-5: poorten --env --dry-run writes nothing', () => {
  test('nieuwe-app-script/AC-5 poorten --env --dry-run does not create .env.local and leaves HEAD, remotes and refs equal', () => {
    const fx = makeFixture();
    const beforehand = [git(fx.repo, 'rev-parse', 'HEAD'), git(fx.repo, 'remote', '-v'), git(fx.repo, 'for-each-ref')];
    const r = runApp(fx, ['poorten', '--env', '--dry-run'], { env: { NIEUWE_APP_BEZETTE_POORTEN: '54324' } });
    expect(r.status, r.out).toBe(0);
    expect(readdirSync(fx.repo)).not.toContain('.env.local');
    expect([
      git(fx.repo, 'rev-parse', 'HEAD'),
      git(fx.repo, 'remote', '-v'),
      git(fx.repo, 'for-each-ref'),
    ]).toStrictEqual(beforehand);
    expect(writingGhCalls(fx)).toStrictEqual([]);
    expect(r.stdout).toMatch(/^\(dry-run\) /m);
    const result = readResult(fx.repo, 'poorten');
    expect(result.dryRun).toBe(true);
    expect(given(result, 'pg'), 'the chosen set is in the result').toBe(54332);
  });
});

describe('nieuwe-app-script/AC-8: an existing .env.local is never overwritten', () => {
  test.each([['poorten'], ['poorten', '--env']])(
    'nieuwe-app-script/AC-8 %s takes over the ports +10 with the default ports taken and leaves .env.local byte-identical',
    async (...args) => {
      await listen(54322, '127.0.0.1');
      await listen(5173, '127.0.0.1');
      const fx = makeFixture();
      const file = writeEnv(fx, envLocalFor(PLUS_TEN));
      const beforehand = readFileSync(file);
      const r = runApp(fx, args);
      expect(r.status, r.out).toBe(0);
      expect(readFileSync(file).equals(beforehand), '.env.local is byte-identical').toBe(true);
      const result = readResult(fx.repo, 'poorten');
      expect(given(result, 'pg')).toBe(54332);
      expect(given(result, 'web')).toBe(5183);
      expect(stepStatus(result, 'env-bestaand')).toBe('ok');
      expect(r.stdout).toContain('✓ .env.local exists; ports taken over (pg 54332, web 5183)');
    },
  );

  test('nieuwe-app-script/AC-8 a missing API_PORT or WEB_PORT gets the default value', () => {
    const fx = makeFixture();
    const withoutApiWeb = ENV_EXAMPLE.split('\n')
      .filter((line) => !line.startsWith('API_PORT=') && !line.startsWith('WEB_PORT='))
      .join('\n');
    const file = writeEnv(fx, withoutApiWeb);
    const beforehand = readFileSync(file);
    const r = runApp(fx, ['poorten']);
    expect(r.status, r.out).toBe(0);
    const result = readResult(fx.repo, 'poorten');
    expect(given(result, 'api')).toBe(8787);
    expect(given(result, 'web')).toBe(5173);
    expect(readFileSync(file).equals(beforehand)).toBe(true);
  });

  test.each([
    { key: 'DATABASE_URL', update: (t: string) => t.replace(/^(DATABASE_URL=.*):54332\//m, '$1:54322/') },
    { key: 'APP_ORIGIN', update: (t: string) => t.replace(/^APP_ORIGIN=.*$/m, 'APP_ORIGIN=http://localhost:5173') },
  ])(
    'nieuwe-app-script/AC-8 an inconsistent .env.local ($sleutel) gives exit code 1, stays byte-identical and shows no values',
    ({ key, update }) => {
      const fx = makeFixture();
      const broken = update(envLocalFor(PLUS_TEN));
      expect(broken, 'the fixture really changed').not.toBe(envLocalFor(PLUS_TEN));
      const file = writeEnv(fx, broken);
      const beforehand = readFileSync(file);
      const r = runApp(fx, ['poorten', '--env']);
      expect(r.status, r.out).toBe(1);
      expect(r.stdout).toContain(`✗ .env.local exists with ports that do not match: ${key}`);
      expect(r.stdout).toContain('→ not overwritten; ask the owner for the port change');
      expect(readFileSync(file).equals(beforehand), '.env.local is byte-identical').toBe(true);
      const result = readResult(fx.repo, 'poorten');
      expect(stepStatus(result, 'env-bestaand')).toBe('fout');
      for (const secret of ['api_user:api_user', 'app_migrator:app_migrator', 'auth_service', 'local-demo-secret'])
        expect(`${r.out}\n${JSON.stringify(result)}`, secret).not.toContain(secret);
    },
  );
});

describe('nieuwe-app-script/AC-18: a masked, empty or incomplete .env.local gives no fallback to the default ports', () => {
  interface TestCase {
    fx: Fixture;
    file: string;
    /** The expected content afterwards; null when the "file" is not a regular file. */
    content: string | null;
  }

  /** Run poorten, require the error, and prove that .env.local is untouched and db-bewijs knows no port afterwards. */
  function requirementError({ fx, file, content }: TestCase, args: string[]): string {
    const r = runApp(fx, args);
    expect(r.status, r.out).toBe(1);
    expect(r.stdout).toContain('✗ .env.local not readable or without ');
    const result = readResult(fx.repo, 'poorten');
    expect(result.uitslag).toBe('fout');
    expect(given(result, 'pg'), 'no gegevens.pg').toBeUndefined();
    expect(stepStatus(result, 'env-bestaand')).toBe('fout');
    chmodSync(file, 0o600);
    if (content !== null) expect(readFileSync(file, 'utf8'), '.env.local is untouched').toBe(content);
    const evidence = runApp(fx, ['db-bewijs']);
    expect(evidence.status).toBe(1);
    expect(evidence.stdout).toContain('✗ PG port unknown');
    expect(psqlLog(fx), 'db-bewijs starts no psql without a port').toStrictEqual([]);
    return r.stdout;
  }

  function testCase(content: string): TestCase {
    const fx = makeFixture();
    return { fx, file: writeEnv(fx, content), content };
  }

  test.each([['poorten'], ['poorten', '--env']])('nieuwe-app-script/AC-18 an empty .env.local (%s)', (...args) => {
    requirementError(testCase(''), args);
  });

  test.each([['poorten'], ['poorten', '--env']])(
    'nieuwe-app-script/AC-18 a .env.local without SMTP_PORT (%s)',
    (...args) => {
      const withoutSmtp = envLocalFor(PLUS_TEN)
        .split('\n')
        .filter((line) => !line.startsWith('SMTP_PORT='))
        .join('\n');
      expect(requirementError(testCase(withoutSmtp), args)).toContain('SMTP_PORT');
    },
  );

  // Mode 000 (as the sandbox masks a .env.*). As root that blocks nothing: then .env.local is a directory, also
  // "not readable".
  test.each([['poorten'], ['poorten', '--env']])(
    'nieuwe-app-script/AC-18 an unreadable .env.local (mode 000, %s)',
    (...args) => {
      const withRights = process.getuid?.() !== 0;
      const g = testCase(envLocalFor(PLUS_TEN));
      if (withRights) chmodSync(g.file, 0o000);
      else {
        rmSync(g.file);
        mkdirSync(g.file);
      }
      requirementError({ ...g, content: withRights ? g.content : null }, args);
    },
  );
});
