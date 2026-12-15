import { chmodSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import {
  ENV_EXAMPLE,
  PLUS_TIEN,
  ROOT,
  draai,
  envLocalVoor,
  gegeven,
  git,
  laadModule,
  leesResultaat,
  luister,
  maakFixture,
  psqlLog,
  ruimOp,
  schrijvendeGhAanroepen,
  stapStatus,
  vrijePoort,
  type Bind,
  type Fixture,
} from './nieuwe-app-kit.ts';

// Tests for `poorten` of scripts/kit/nieuwe-app.mjs (spec nieuwe-app-script: AC-5 for poorten --env, AC-6, AC-7, AC-8
// and AC-18), written before the build. The port choice is also tested as a function with an injected bind function,
// so the IPv6 cases can fail on a machine without IPv6 too; besides that, real listeners in the test process.
afterEach(ruimOp);
const mod = await laadModule();

const SLEUTELS = [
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
const URL_SLEUTELS = ['DATABASE_URL', 'AUTH_DATABASE_URL', 'JOBS_DATABASE_URL', 'MIGRATOR_DATABASE_URL', 'SMTP_URL'];

/** A bind function that reports only the given (port, host) pairs as taken; without a host: every host. */
function bezet(paren: [number, string?][]): Bind {
  return (poort, host) => Promise.resolve(!paren.some(([p, h]) => p === poort && (h === undefined || h === host)));
}
const PLUS_NUL = { pg: 54322, mailUi: 54324, smtp: 54325, api: 8787, web: 5173 };

function schrijfEnv(fx: Fixture, inhoud: string): string {
  const bestand = path.join(fx.repo, '.env.local');
  writeFileSync(bestand, inhoud);
  return bestand;
}

function sleutelWaarden(tekst: string): Map<string, string> {
  const uit = new Map<string, string>();
  for (const regel of tekst.split('\n')) {
    const m = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(regel);
    if (m !== null) uit.set(m[1] ?? '', m[2] ?? '');
  }
  return uit;
}

describe('nieuwe-app-script/AC-6: port choice', () => {
  test('nieuwe-app-script/AC-6 with 54324 taken all five ports are base + 10 and the origin is http://localhost:5183', async () => {
    const set = await mod.kiesPoortenset({ bind: bezet([[54324]]), ipv6: false });
    expect(set).toStrictEqual(PLUS_TIEN);
  });

  test('nieuwe-app-script/AC-6 without taken ports the port choice picks the default set (+0)', async () => {
    const set = await mod.kiesPoortenset({ bind: bezet([]), ipv6: false });
    expect(set).toStrictEqual({ ...PLUS_NUL, origin: 'http://localhost:5173' });
  });

  test('nieuwe-app-script/AC-6 the first free set counts on up to +90', async () => {
    const bezetteWeb = [5173, 5183, 5193].map((p): [number] => [p]);
    const set = await mod.kiesPoortenset({ bind: bezet(bezetteWeb), ipv6: false });
    expect(set?.web).toBe(5203);
    expect(set?.pg).toBe(54352);
    expect(set?.origin).toBe('http://localhost:5203');
  });

  test('nieuwe-app-script/AC-6 if all ten sets are taken, the port choice gives null', async () => {
    const alleWeb = Array.from({ length: 10 }, (_leeg, k): [number] => [5173 + 10 * k]);
    expect(await mod.kiesPoortenset({ bind: bezet(alleWeb), ipv6: false })).toBeNull();
  });

  test('nieuwe-app-script/AC-6 a listener only on [::1]:5173 keeps ports +0 from being picked (IPv6)', async () => {
    const bind = bezet([[5173, '::1']]);
    const met = await mod.kiesPoortenset({ bind, ipv6: true });
    expect(met?.web, 'the IPv6 listener counts').toBe(5183);
    expect(await mod.isVrij(5173, { bind, ipv6: true })).toBe(false);
    const zonder = await mod.kiesPoortenset({ bind, ipv6: false });
    expect(zonder?.web, 'without IPv6 on the machine ::1 does not count').toBe(5173);
  });

  test('nieuwe-app-script/AC-6 isVrij tries 127.0.0.1 and 0.0.0.0, and with IPv6 also ::1 and ::', async () => {
    const gezien: string[] = [];
    const bind: Bind = (poort, host) => {
      if (poort === 5173) gezien.push(host);
      return Promise.resolve(true);
    };
    expect(await mod.isVrij(5173, { bind, ipv6: false })).toBe(true);
    expect([...gezien].sort()).toStrictEqual(['0.0.0.0', '127.0.0.1']);
    gezien.length = 0;
    expect(await mod.isVrij(5173, { bind, ipv6: true })).toBe(true);
    expect([...gezien].sort()).toStrictEqual(['0.0.0.0', '127.0.0.1', '::', '::1']);
  });

  test('nieuwe-app-script/AC-6 isVrij sees a real listener in the test process as taken', async () => {
    const poort = await vrijePoort();
    expect(await mod.isVrij(poort)).toBe(true);
    expect(await luister(poort, '127.0.0.1')).toBe(true);
    expect(await mod.isVrij(poort)).toBe(false);
  });

  // With the real bind: which set is free after +0 depends on the host (a stack on +10 or +20, #856). The test
  // requires that the CLI sees the listener (not +0) and picks the same set as the real port choice in the test
  // process; exactly +10 is tested by the port choice with an injected bind above.
  test('nieuwe-app-script/AC-6 the CLI sees a real listener on 54324 and picks the same set as the real port choice', async () => {
    // Whether the listener succeeds or 54324 was already taken (the own stack on +0): afterwards it is taken. Do not
    // require that it succeeds, or the test fails precisely in the case of #856.
    await luister(54324, '127.0.0.1');
    const verwacht = await mod.kiesPoortenset();
    expect(verwacht, 'there is a free set on the host').not.toBeNull();
    expect(verwacht?.pg, 'the real port choice skips +0').not.toBe(54322);
    const fx = maakFixture();
    const r = draai(fx, ['poorten']);
    expect(r.status, r.uit).toBe(0);
    const resultaat = leesResultaat(fx.repo, 'poorten');
    for (const naam of ['pg', 'mailUi', 'smtp', 'api', 'web', 'origin'] as const)
      expect(gegeven(resultaat, naam), naam).toBe(verwacht?.[naam]);
    expect(readdirSync(fx.repo), 'without --env poorten writes nothing').not.toContain('.env.local');
  });

  test('nieuwe-app-script/AC-6 if all ten sets are taken, the CLI gives exit code 1 with the message and the recovery', async () => {
    for (let k = 0; k < 10; k++) await luister(5173 + 10 * k, '127.0.0.1');
    const fx = maakFixture();
    const r = draai(fx, ['poorten']);
    expect(r.status, r.uit).toBe(1);
    expect(r.stdout).toContain('✗ no free port set between +0 and +90');
    expect(r.stdout).toContain(
      '→ stop an old stack of this slug or ask the owner (docs/nieuwe-app.md, Fout → oorzaak)',
    );
    expect(leesResultaat(fx.repo, 'poorten').uitslag).toBe('fout');
  });
});

describe('nieuwe-app-script/AC-7: poorten --env writes .env.local from .env.example', () => {
  const echt = readFileSync(path.join(ROOT, '.env.example'), 'utf8');

  test.each([
    { bron: 'the fixture .env.example', voorbeeld: ENV_EXAMPLE },
    { bron: 'the real .env.example of the template', voorbeeld: echt },
  ])(
    'nieuwe-app-script/AC-7 maakEnvLocal differs from $bron only in the keys of how it works item 6',
    ({ voorbeeld }) => {
      const lokaal = mod.maakEnvLocal(voorbeeld, PLUS_TIEN);
      expect(mod.ENV_SLEUTELS, 'the script exports ENV_SLEUTELS').toStrictEqual(SLEUTELS);
      const rest = (tekst: string): string[] =>
        tekst.split('\n').filter((regel) => !SLEUTELS.includes(regel.split('=')[0] ?? ''));
      expect(rest(lokaal), 'all other lines (comments, APP_ENV, AUTH_SECRET) are equal').toStrictEqual(rest(voorbeeld));
      const oud = sleutelWaarden(voorbeeld);
      const nieuw = sleutelWaarden(lokaal);
      for (const [sleutel, waarde] of oud)
        if (!SLEUTELS.includes(sleutel)) expect(nieuw.get(sleutel), sleutel).toBe(waarde);
      expect(nieuw.get('PG_PORT')).toBe('54332');
      expect(nieuw.get('MAIL_UI_PORT')).toBe('54334');
      expect(nieuw.get('SMTP_PORT')).toBe('54335');
      expect(nieuw.get('API_PORT')).toBe('8797');
      expect(nieuw.get('WEB_PORT')).toBe('5183');
      expect(nieuw.get('APP_ORIGIN')).toBe('http://localhost:5183');
      expect(nieuw.get('AUTH_BASE_URL')).toBe('http://localhost:5183');
      const poortVan: Record<string, string> = {
        DATABASE_URL: '54332',
        AUTH_DATABASE_URL: '54332',
        JOBS_DATABASE_URL: '54332',
        MIGRATOR_DATABASE_URL: '54332',
        SMTP_URL: '54335',
      };
      for (const sleutel of URL_SLEUTELS) {
        const a = new URL(oud.get(sleutel) ?? '');
        const b = new URL(nieuw.get(sleutel) ?? '');
        expect([b.protocol, b.hostname, b.username, b.password, b.pathname, b.search], sleutel).toStrictEqual([
          a.protocol,
          a.hostname,
          a.username,
          a.password,
          a.pathname,
          a.search,
        ]);
        expect(b.port, sleutel).toBe(poortVan[sleutel]);
      }
    },
  );

  test('nieuwe-app-script/AC-7 the CLI writes .env.local equal to the oracle for +10 and leaves .env.example in place', () => {
    const fx = maakFixture();
    const r = draai(fx, ['poorten', '--env'], { env: { NIEUWE_APP_BEZETTE_POORTEN: '54324' } });
    expect(r.status, r.uit).toBe(0);
    expect(readFileSync(path.join(fx.repo, '.env.local'), 'utf8')).toBe(envLocalVoor(PLUS_TIEN));
    expect(git(fx.repo, 'status', '--porcelain'), '.env.local is ignored, .env.example unchanged').toBe('');
    const resultaat = leesResultaat(fx.repo, 'poorten');
    expect(gegeven(resultaat, 'origin')).toBe('http://localhost:5183');
    expect(JSON.stringify(resultaat), 'no content of .env.local in the result').not.toContain('local-demo-secret');
  });

  // Hermetic (#856): NIEUWE_APP_BEZETTE_POORTEN='' reports nothing as taken, even when something runs on the host. The
  // listener on 54322 mimics the own local stack; without the test variable the CLI would therefore pick +10.
  test('nieuwe-app-script/AC-7 without taken ports .env.local equals .env.example (default ports)', async () => {
    await luister(54322, '127.0.0.1');
    const fx = maakFixture();
    const r = draai(fx, ['poorten', '--env'], { env: { NIEUWE_APP_BEZETTE_POORTEN: '' } });
    expect(r.status, r.uit).toBe(0);
    const lokaal = readFileSync(path.join(fx.repo, '.env.local'), 'utf8');
    const kozen = leesResultaat(fx.repo, 'poorten');
    expect(lokaal).toBe(envLocalVoor({ ...PLUS_NUL, origin: 'http://localhost:5173' }));
    expect(gegeven(kozen, 'pg')).toBe(54322);
  });
});

describe('nieuwe-app-script/AC-5: poorten --env --dry-run writes nothing', () => {
  test('nieuwe-app-script/AC-5 poorten --env --dry-run does not create .env.local and leaves HEAD, remotes and refs equal', () => {
    const fx = maakFixture();
    const vooraf = [git(fx.repo, 'rev-parse', 'HEAD'), git(fx.repo, 'remote', '-v'), git(fx.repo, 'for-each-ref')];
    const r = draai(fx, ['poorten', '--env', '--dry-run'], { env: { NIEUWE_APP_BEZETTE_POORTEN: '54324' } });
    expect(r.status, r.uit).toBe(0);
    expect(readdirSync(fx.repo)).not.toContain('.env.local');
    expect([
      git(fx.repo, 'rev-parse', 'HEAD'),
      git(fx.repo, 'remote', '-v'),
      git(fx.repo, 'for-each-ref'),
    ]).toStrictEqual(vooraf);
    expect(schrijvendeGhAanroepen(fx)).toStrictEqual([]);
    expect(r.stdout).toMatch(/^\(dry-run\) /m);
    const resultaat = leesResultaat(fx.repo, 'poorten');
    expect(resultaat.dryRun).toBe(true);
    expect(gegeven(resultaat, 'pg'), 'the chosen set is in the result').toBe(54332);
  });
});

describe('nieuwe-app-script/AC-8: an existing .env.local is never overwritten', () => {
  test.each([['poorten'], ['poorten', '--env']])(
    'nieuwe-app-script/AC-8 %s takes over the ports +10 with the default ports taken and leaves .env.local byte-identical',
    async (...args) => {
      await luister(54322, '127.0.0.1');
      await luister(5173, '127.0.0.1');
      const fx = maakFixture();
      const bestand = schrijfEnv(fx, envLocalVoor(PLUS_TIEN));
      const vooraf = readFileSync(bestand);
      const r = draai(fx, args);
      expect(r.status, r.uit).toBe(0);
      expect(readFileSync(bestand).equals(vooraf), '.env.local is byte-identical').toBe(true);
      const resultaat = leesResultaat(fx.repo, 'poorten');
      expect(gegeven(resultaat, 'pg')).toBe(54332);
      expect(gegeven(resultaat, 'web')).toBe(5183);
      expect(stapStatus(resultaat, 'env-bestaand')).toBe('ok');
      expect(r.stdout).toContain('✓ .env.local exists; ports taken over (pg 54332, web 5183)');
    },
  );

  test('nieuwe-app-script/AC-8 a missing API_PORT or WEB_PORT gets the default value', () => {
    const fx = maakFixture();
    const zonderApiWeb = ENV_EXAMPLE.split('\n')
      .filter((regel) => !regel.startsWith('API_PORT=') && !regel.startsWith('WEB_PORT='))
      .join('\n');
    const bestand = schrijfEnv(fx, zonderApiWeb);
    const vooraf = readFileSync(bestand);
    const r = draai(fx, ['poorten']);
    expect(r.status, r.uit).toBe(0);
    const resultaat = leesResultaat(fx.repo, 'poorten');
    expect(gegeven(resultaat, 'api')).toBe(8787);
    expect(gegeven(resultaat, 'web')).toBe(5173);
    expect(readFileSync(bestand).equals(vooraf)).toBe(true);
  });

  test.each([
    { sleutel: 'DATABASE_URL', wijzig: (t: string) => t.replace(/^(DATABASE_URL=.*):54332\//m, '$1:54322/') },
    { sleutel: 'APP_ORIGIN', wijzig: (t: string) => t.replace(/^APP_ORIGIN=.*$/m, 'APP_ORIGIN=http://localhost:5173') },
  ])(
    'nieuwe-app-script/AC-8 an inconsistent .env.local ($sleutel) gives exit code 1, stays byte-identical and shows no values',
    ({ sleutel, wijzig }) => {
      const fx = maakFixture();
      const kapot = wijzig(envLocalVoor(PLUS_TIEN));
      expect(kapot, 'the fixture really changed').not.toBe(envLocalVoor(PLUS_TIEN));
      const bestand = schrijfEnv(fx, kapot);
      const vooraf = readFileSync(bestand);
      const r = draai(fx, ['poorten', '--env']);
      expect(r.status, r.uit).toBe(1);
      expect(r.stdout).toContain(`✗ .env.local exists with ports that do not match: ${sleutel}`);
      expect(r.stdout).toContain('→ not overwritten; ask the owner for the port change');
      expect(readFileSync(bestand).equals(vooraf), '.env.local is byte-identical').toBe(true);
      const resultaat = leesResultaat(fx.repo, 'poorten');
      expect(stapStatus(resultaat, 'env-bestaand')).toBe('fout');
      for (const geheim of ['api_user:api_user', 'app_migrator:app_migrator', 'auth_service', 'local-demo-secret'])
        expect(`${r.uit}\n${JSON.stringify(resultaat)}`, geheim).not.toContain(geheim);
    },
  );
});

describe('nieuwe-app-script/AC-18: a masked, empty or incomplete .env.local gives no fallback to the default ports', () => {
  interface Geval {
    fx: Fixture;
    bestand: string;
    /** The expected content afterwards; null when the "file" is not a regular file. */
    inhoud: string | null;
  }

  /** Run poorten, require the error, and prove that .env.local is untouched and db-bewijs knows no port afterwards. */
  function eisFout({ fx, bestand, inhoud }: Geval, args: string[]): string {
    const r = draai(fx, args);
    expect(r.status, r.uit).toBe(1);
    expect(r.stdout).toContain('✗ .env.local not readable or without ');
    const resultaat = leesResultaat(fx.repo, 'poorten');
    expect(resultaat.uitslag).toBe('fout');
    expect(gegeven(resultaat, 'pg'), 'no gegevens.pg').toBeUndefined();
    expect(stapStatus(resultaat, 'env-bestaand')).toBe('fout');
    chmodSync(bestand, 0o600);
    if (inhoud !== null) expect(readFileSync(bestand, 'utf8'), '.env.local is untouched').toBe(inhoud);
    const bewijs = draai(fx, ['db-bewijs']);
    expect(bewijs.status).toBe(1);
    expect(bewijs.stdout).toContain('✗ PG port unknown');
    expect(psqlLog(fx), 'db-bewijs starts no psql without a port').toStrictEqual([]);
    return r.stdout;
  }

  function geval(inhoud: string): Geval {
    const fx = maakFixture();
    return { fx, bestand: schrijfEnv(fx, inhoud), inhoud };
  }

  test.each([['poorten'], ['poorten', '--env']])('nieuwe-app-script/AC-18 an empty .env.local (%s)', (...args) => {
    eisFout(geval(''), args);
  });

  test.each([['poorten'], ['poorten', '--env']])(
    'nieuwe-app-script/AC-18 a .env.local without SMTP_PORT (%s)',
    (...args) => {
      const zonderSmtp = envLocalVoor(PLUS_TIEN)
        .split('\n')
        .filter((regel) => !regel.startsWith('SMTP_PORT='))
        .join('\n');
      expect(eisFout(geval(zonderSmtp), args)).toContain('SMTP_PORT');
    },
  );

  // Mode 000 (as the sandbox masks a .env.*). As root that blocks nothing: then .env.local is a directory, also
  // "not readable".
  test.each([['poorten'], ['poorten', '--env']])(
    'nieuwe-app-script/AC-18 an unreadable .env.local (mode 000, %s)',
    (...args) => {
      const metRechten = process.getuid?.() !== 0;
      const g = geval(envLocalVoor(PLUS_TIEN));
      if (metRechten) chmodSync(g.bestand, 0o000);
      else {
        rmSync(g.bestand);
        mkdirSync(g.bestand);
      }
      eisFout({ ...g, inhoud: metRechten ? g.inhoud : null }, args);
    },
  );
});
