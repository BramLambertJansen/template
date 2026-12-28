import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import {
  ROOT,
  SCRIPT,
  draai,
  eisScript,
  ghLog,
  git,
  leesResultaat,
  luister,
  maakFixture,
  gestarteNepCommandos,
  resultaatPad,
  ruimOp,
  stapStatus,
  stap,
  tijdelijk,
  type Fixture,
} from './nieuwe-app-kit.ts';

// Tests for scripts/kit/nieuwe-app.mjs (spec docs/template/specs/nieuwe-app-script.md, build step 1), written before
// the build. Here: AC-1 (no docker, pnpm, npm, sudo; only node: imports), AC-2 (result file and exit codes) and
// AC-12 (preflight).
// The tests of the subcommands poorten and db-bewijs are in nieuwe-app-poorten.test.ts and
// nieuwe-app-db-bewijs.test.ts.
afterEach(ruimOp);

// CHANGED (old-app-route-removed, ADR 0133): koppel and repo-instellingen are gone from the usage line.
const GEBRUIK = 'Usage: node scripts/kit/nieuwe-app.mjs <preflight|poorten|db-bewijs> [opties] [--dry-run]';

function bron(): string {
  eisScript();
  return readFileSync(SCRIPT, 'utf8');
}

describe('nieuwe-app-script/AC-1: no docker, pnpm, npm or sudo, and only node: imports', () => {
  const DEELCOMMANDOS: string[][] = [['preflight'], ['poorten'], ['poorten', '--env'], ['db-bewijs', '--pg', '54332']];

  test.each(DEELCOMMANDOS)(
    'nieuwe-app-script/AC-1 %s starts no docker, pnpm, npm or sudo, not even with --dry-run',
    (...args) => {
      for (const extra of [[], ['--dry-run']]) {
        const fx = maakFixture();
        draai(fx, [...args, ...extra]);
        expect(gestarteNepCommandos(fx), `${args.join(' ')} ${extra.join(' ')}: a fake command was started`).toBe('');
      }
    },
  );

  // CHANGED (old-app-route-removed, ADR 0133): the one dynamic import, ./ruleset-controle.mjs for
  // `repo-instellingen --controleer`, left with that subcommand, so there is none again.
  test('nieuwe-app-script/AC-1 the static imports have only the prefix node: and there is no dynamic import()', () => {
    const tekst = bron();
    const statisch = [...tekst.matchAll(/^\s*(?:import|export)\s[^;]*?\sfrom\s+['"]([^'"]+)['"]/gm)].map(
      (m) => m[1] ?? '',
    );
    const kaal = [...tekst.matchAll(/^\s*import\s+['"]([^'"]+)['"]/gm)].map((m) => m[1] ?? '');
    const imports = [...statisch, ...kaal];
    expect(imports.length, 'the script imports at least node:util and node:child_process').toBeGreaterThan(1);
    expect(imports.filter((naam) => !naam.startsWith('node:'))).toStrictEqual([]);
    const dynamisch = [...tekst.matchAll(/\bimport\s*\(\s*([^)]*?)\s*\)/g)].map((m) => m[1] ?? '');
    expect(dynamisch).toStrictEqual([]);
  });

  test('nieuwe-app-script/AC-1 the script does not call docker, pnpm, npm, sudo or git push (static source)', () => {
    const tekst = bron();
    for (const verboden of [
      "'docker'",
      '"docker"',
      "'pnpm'",
      '"pnpm"',
      "'npm'",
      '"npm"',
      "'sudo'",
      '"sudo"',
      "'push'",
      '"push"',
    ])
      expect(tekst, `the source names ${verboden}`).not.toContain(verboden);
  });
});

describe('nieuwe-app-script/AC-2: result file, exit code and usage', () => {
  function controleer(fx: Fixture, commando: string, status: number | null): void {
    const resultaat = leesResultaat(fx.repo, commando);
    expect(resultaat.commando).toBe(commando);
    expect(resultaat.head, 'head is git rev-parse HEAD after the run').toBe(git(fx.repo, 'rev-parse', 'HEAD'));
    expect(resultaat.uitslag === 'ok', `uitslag ${resultaat.uitslag} matches exit code ${String(status)}`).toBe(
      status === 0,
    );
    expect(resultaat.stappen.length).toBeGreaterThan(0);
    for (const s of resultaat.stappen) {
      expect(s.melding).not.toBe('');
      if (s.status === 'fout') expect(s.herstel, `step ${s.id} is fout: herstel is not null`).not.toBeNull();
    }
  }

  test.each([
    { commando: 'preflight', args: ['preflight'] },
    { commando: 'poorten', args: ['poorten'] },
    { commando: 'db-bewijs', args: ['db-bewijs', '--pg', '54332'] },
  ])(
    'nieuwe-app-script/AC-2 $commando writes <git-root>/.template/nieuwe-app-$commando.json, also from a subdirectory',
    ({ commando, args }) => {
      const fx = maakFixture();
      const sub = path.join(fx.repo, 'db', 'migrations');
      const r = draai(fx, args, { cwd: sub });
      controleer(fx, commando, r.status);
      expect(readdirSync(sub), 'not in the subdirectory').not.toContain('.template');
      expect(r.stdout).toMatch(
        new RegExp(`^(?:✗ )?nieuwe-app ${commando}: .* → \\.template/nieuwe-app-${commando}\\.json$`, 'm'),
      );
    },
  );

  test('nieuwe-app-script/AC-2 the closing line of a successful and a failed run', () => {
    const ok = draai(maakFixture(), ['db-bewijs', '--pg', '54332']);
    expect(ok.status, ok.uit).toBe(0);
    expect(ok.stdout).toMatch(/^nieuwe-app db-bewijs: ok \(6 steps\) → \.template\/nieuwe-app-db-bewijs\.json$/m);
    const fout = draai(maakFixture(), ['db-bewijs']);
    expect(fout.status).toBe(1);
    expect(fout.stdout).toMatch(/^✗ nieuwe-app db-bewijs: 1 error\(s\) → \.template\/nieuwe-app-db-bewijs\.json$/m);
  });

  // CHANGED (old-app-route-removed, ADR 0133): the two cases below held these through koppel and repo-instellingen.
  test('nieuwe-app-script/AC-2 a failed run writes a fout step with its repair in the result file', () => {
    const fx = maakFixture();
    const r = draai(fx, ['db-bewijs']);
    expect(r.status, r.uit).toBe(1);
    const resultaat = leesResultaat(fx.repo, 'db-bewijs');
    expect(resultaat.uitslag).toBe('fout');
    expect(stap(resultaat, 'pg-poort').status).toBe('fout');
    expect(stap(resultaat, 'pg-poort').herstel).toBe('first poorten, or pass --pg <port>');
  });

  test('nieuwe-app-script/AC-5 a failing dry run gives exit code 1 and a result file with uitslag fout and dryRun true', () => {
    const fx = maakFixture();
    const r = draai(fx, ['db-bewijs', '--dry-run']);
    expect(r.status, r.uit).toBe(1);
    expect(r.stdout).toContain('✗ PG port unknown');
    const resultaat = leesResultaat(fx.repo, 'db-bewijs');
    expect(resultaat.uitslag).toBe('fout');
    expect(resultaat.dryRun).toBe(true);
  });

  test('nieuwe-app-script/AC-2 an invalid option value gives exit code 2, the reason, the usage line and no gh call', () => {
    const fx = maakFixture();
    const r = draai(fx, ['preflight', '--zichtbaarheid', 'internal']);
    expect(r.status, r.uit).toBe(2);
    expect(r.stderr.split('\n')).toStrictEqual([
      '✗ nieuwe-app: --zichtbaarheid internal: choose public or private',
      GEBRUIK,
      '',
    ]);
    expect(ghLog(fx)).toStrictEqual([]);
    expect(existsSync(resultaatPad(fx.repo, 'preflight')), 'no result file').toBe(false);
  });

  test('nieuwe-app-script/AC-2 .template/ is in .gitignore of the template', () => {
    const r = git(ROOT, 'check-ignore', '.template/x');
    expect(r).toBe('.template/x');
  });

  test('nieuwe-app-script/AC-2 outside a git repo preflight writes to $HOME/setup/.template/ with head null', () => {
    const fx = maakFixture();
    const buiten = tijdelijk('nieuwe-app-outside-');
    const r = draai(fx, ['preflight'], { cwd: buiten });
    const resultaat = leesResultaat(path.join(fx.home, 'setup'), 'preflight');
    expect(resultaat.head).toBeNull();
    expect(resultaat.uitslag === 'ok', r.uit).toBe(r.status === 0);
    expect(existsSync(path.join(buiten, '.template')), 'not in the working directory').toBe(false);
  });

  test('nieuwe-app-script/AC-2 an unknown option gives exit code 2 and removes the old result file', () => {
    const fx = maakFixture();
    const oud = resultaatPad(fx.repo, 'poorten');
    mkdirSync(path.dirname(oud), { recursive: true });
    writeFileSync(oud, JSON.stringify({ schema: 1, uitslag: 'ok' }));
    const r = draai(fx, ['poorten', '--unknown']);
    expect(r.status, r.uit).toBe(2);
    expect(existsSync(oud), 'the old file is gone').toBe(false);
  });

  test('nieuwe-app-script/AC-2 an unknown subcommand gives exit code 2, the usage line and no new file', () => {
    const fx = maakFixture();
    const map = path.join(fx.repo, '.template');
    mkdirSync(map);
    writeFileSync(path.join(map, 'nieuwe-app-poorten.json'), '{"old":true}');
    for (const args of [['unknown'], []]) {
      const r = draai(fx, args);
      expect(r.status, r.uit).toBe(2);
      expect(r.uit).toContain(GEBRUIK);
      expect(readdirSync(map)).toStrictEqual(['nieuwe-app-poorten.json']);
      expect(readFileSync(path.join(map, 'nieuwe-app-poorten.json'), 'utf8')).toBe('{"old":true}');
    }
  });

  test('nieuwe-app-script/AC-2 a stale result file of the previous run is gone at the start (aborted run)', () => {
    const fx = maakFixture();
    draai(fx, ['db-bewijs', '--pg', '54332']);
    const eerste = leesResultaat(fx.repo, 'db-bewijs');
    expect(eerste.uitslag).toBe('ok');
    const tweede = draai(fx, ['db-bewijs']);
    expect(tweede.status).toBe(1);
    expect(leesResultaat(fx.repo, 'db-bewijs').uitslag, 'no old ok stays behind').toBe('fout');
  });
});

describe('nieuwe-app-script/AC-12: preflight', () => {
  const fixture = (extra: Parameters<typeof maakFixture>[0] = {}): Fixture => maakFixture(extra);
  const preflight = (fx: Fixture, env: Record<string, string> = {}, args: string[] = []) => {
    const r = draai(fx, ['preflight', ...args], { env });
    return { r, resultaat: leesResultaat(fx.repo, 'preflight') };
  };

  test('nieuwe-app-script/AC-12 a valid fixture gives exit code 0 and the closing line', () => {
    const fx = fixture();
    const { r, resultaat } = preflight(fx, {}, ['--slug', 'mijn-app', '--zichtbaarheid', 'public']);
    // CHANGED (old-app-route-removed, ADR 0133): "no writing gh call" was only held by the removed subcommands. The
    // allowed calls are named, so that every other call is red, whatever its flags.
    expect(ghLog(fx)).toStrictEqual([
      ['auth', 'status'],
      ['api', 'repos/owner/template', '--jq', '.is_template'],
      ['api', 'user', '--jq', '.login'],
      ['api', 'repos/tester/mijn-app', '--jq', '.full_name'],
    ]);
    expect(r.status, r.uit).toBe(0);
    expect(r.stdout).toMatch(/^nieuwe-app preflight: ok \(\d+ steps\) → \.template\/nieuwe-app-preflight\.json$/m);
    for (const id of ['os', 'pad', 'tools', 'inotify', 'gh-login', 'template', 'slug'])
      expect(stapStatus(resultaat, id), id).toBe('ok');
  });

  test.each([
    { naam: 'Ubuntu 22.04', inhoud: 'NAME="Ubuntu"\nID=ubuntu\nVERSION_ID="22.04"\n', bevat: '22.04' },
    { naam: 'macOS (no /etc/os-release)', inhoud: null, bevat: '' },
  ])('nieuwe-app-script/AC-12 os is fout with $naam', ({ inhoud, bevat }) => {
    const fx = fixture();
    const env: Record<string, string> = {};
    if (inhoud === null) env['NIEUWE_APP_OS_RELEASE'] = path.join(fx.home, 'does-not-exist');
    else writeFileSync(path.join(fx.home, 'bestanden', 'os-release'), inhoud);
    const { r, resultaat } = preflight(fx, env);
    expect(r.status).toBe(1);
    expect(stapStatus(resultaat, 'os')).toBe('fout');
    expect(r.stdout).toContain('✗ operating system not supported: ');
    expect(r.stdout).toContain(bevat);
    expect(r.stdout).toContain('→ this setup supports Ubuntu 24.04 and 26.04 (START-NIEUWE-APP.md)');
  });

  test.each(['24.04', '26.04'])('nieuwe-app-script/AC-12 os is ok with Ubuntu %s', (versie) => {
    const fx = fixture();
    writeFileSync(path.join(fx.home, 'bestanden', 'os-release'), `ID=ubuntu\nVERSION_ID="${versie}"\n`);
    expect(stapStatus(preflight(fx).resultaat, 'os')).toBe('ok');
  });

  test.each(['/mnt/c/Users/bmj/code/app', '/mnt/d'])('nieuwe-app-script/AC-12 pad is fout under %s', (werkmap) => {
    const { r, resultaat } = preflight(fixture(), { NIEUWE_APP_WERKMAP: werkmap });
    expect(r.status).toBe(1);
    expect(stapStatus(resultaat, 'pad')).toBe('fout');
  });

  test('nieuwe-app-script/AC-12 pad is ok on ext4 (/home/…)', () => {
    expect(stapStatus(preflight(fixture(), { NIEUWE_APP_WERKMAP: '/home/bmj/code/app' }).resultaat, 'pad')).toBe('ok');
  });

  test('nieuwe-app-script/AC-12 systemd is fout in WSL without systemd as PID 1', () => {
    const fx = fixture();
    writeFileSync(path.join(fx.home, 'bestanden', 'pid1'), 'init\n');
    const { r, resultaat } = preflight(fx);
    expect(r.status).toBe(1);
    expect(stapStatus(resultaat, 'systemd')).toBe('fout');
  });

  test('nieuwe-app-script/AC-12 outside WSL PID 1 does not count (systemd is not fout)', () => {
    const fx = fixture();
    writeFileSync(path.join(fx.home, 'bestanden', 'pid1'), 'init\n');
    const env = { ...fx.env };
    Reflect.deleteProperty(env, 'WSL_DISTRO_NAME');
    const r = draai({ ...fx, env }, ['preflight']);
    expect(stapStatus(leesResultaat(fx.repo, 'preflight'), 'systemd')).not.toBe('fout');
    expect(r.stdout).not.toContain('✗ systemd');
  });

  test('nieuwe-app-script/AC-12 tools is fout without psql, with psql in the message', () => {
    const { r, resultaat } = preflight(fixture({ zonderPsql: true }));
    expect(r.status).toBe(1);
    expect(stapStatus(resultaat, 'tools')).toBe('fout');
    expect(stap(resultaat, 'tools').melding).toContain('psql');
  });

  test('nieuwe-app-script/AC-12 tools is fout without ~/.local/bin/mise', () => {
    const fx = maakFixture();
    rmSync(path.join(fx.home, '.local', 'bin', 'mise'));
    const r = draai(fx, ['preflight']);
    expect(r.status).toBe(1);
    const resultaat = leesResultaat(fx.repo, 'preflight');
    expect(stapStatus(resultaat, 'tools')).toBe('fout');
    expect(stap(resultaat, 'tools').melding).toContain('mise');
  });

  test('nieuwe-app-script/AC-12 inotify is fout at 8192 and ok at 524288', () => {
    const fx = fixture();
    writeFileSync(path.join(fx.home, 'bestanden', 'inotify'), '8192\n');
    const { r, resultaat } = preflight(fx);
    expect(r.status).toBe(1);
    expect(stapStatus(resultaat, 'inotify')).toBe('fout');
    writeFileSync(path.join(fx.home, 'bestanden', 'inotify'), '524288\n');
    expect(stapStatus(preflight(fx).resultaat, 'inotify')).toBe('ok');
  });

  test('nieuwe-app-script/AC-12 gh-login is fout without the scope workflow', () => {
    const fx = fixture({
      gh: (db) => ({
        ...db,
        authStatus:
          "github.com\n  ✓ Logged in to github.com account tester (keyring)\n  - Token scopes: 'gist', 'repo'\n",
        scopes: 'gist, repo',
      }),
    });
    const { r, resultaat } = preflight(fx);
    expect(r.status).toBe(1);
    expect(stapStatus(resultaat, 'gh-login')).toBe('fout');
  });

  test('nieuwe-app-script/AC-12 template is fout when the repo is not a template', () => {
    const fx = fixture({
      gh: (db) => ({
        ...db,
        api: { ...db.api, 'repos/owner/template': { is_template: false, full_name: 'owner/template' } },
      }),
    });
    const { r, resultaat } = preflight(fx);
    expect(r.status).toBe(1);
    expect(stapStatus(resultaat, 'template')).toBe('fout');
  });

  describe('outside a repo', () => {
    // The real script with HOME in the fixture: next to it stands no START-NIEUWE-APP.md, so ~/setup counts.
    const inSetup = (start: string | null): Fixture => {
      const fx = fixture({
        gh: (db) => ({
          ...db,
          api: {
            ...db.api,
            'repos/owner/starter': { is_template: true, full_name: 'owner/starter' },
            'repos/owner/template': { is_template: false, full_name: 'owner/template' },
          },
        }),
      });
      mkdirSync(path.join(fx.home, 'setup'));
      if (start !== null) writeFileSync(path.join(fx.home, 'setup', 'START-NIEUWE-APP.md'), start);
      return fx;
    };
    const run = (fx: Fixture) => draai(fx, ['preflight'], { cwd: path.join(fx.home, 'setup') });
    const LINK = 'curl -fsSL https://raw.githubusercontent.com/owner/template/main/docs/nieuwe-app.md\n';

    test('nieuwe-app-script/AC-12 outside a repo preflight checks the repo in "You start a new application from [owner/repo]" of START-NIEUWE-APP.md, not that of the download links', () => {
      const r = run(
        inSetup(
          `# Start\n\n${LINK}\nYou start a new application from [owner/starter](https://github.com/owner/starter).\n`,
        ),
      );
      expect(r.status, r.uit).toBe(0);
      expect(r.stdout).toContain('✓ owner/starter is a template repo');
      const real = readFileSync(path.join(ROOT, 'START-NIEUWE-APP.md'), 'utf8');
      expect(run(inSetup(real)).stdout).toContain('BramLambertJansen/app-starter');
    });

    test('nieuwe-app-script/AC-12 outside a repo preflight fails without START-NIEUWE-APP.md and with one that lacks that sentence', () => {
      for (const start of [null, `# Start\n\n${LINK}`]) {
        const r = run(inSetup(start));
        expect(r.status, r.uit).toBe(1);
        expect(r.stdout).toContain(
          '✗ starter unknown: no .claude/gates.json, and no START-NIEUWE-APP.md next to the script that names the starter',
        );
        expect(r.stdout).toContain('→ run preflight from ~/setup (START-NIEUWE-APP.md, step 6) or from the app repo');
      }
    });
  });

  test('nieuwe-app-script/AC-12 a gh error on the template repo prints only its first line', () => {
    const fx = fixture({
      gh: (db) => ({ ...db, faalt: { 'repos/owner/template': 'gh: Server Error (HTTP 500)\nsecond line of gh\n' } }),
    });
    const { r, resultaat } = preflight(fx);
    expect(r.status, r.uit).toBe(1);
    expect(stap(resultaat, 'template').melding).toBe('owner/template cannot be read: gh: Server Error (HTTP 500)');
    expect(r.stdout).toContain('✗ owner/template cannot be read: gh: Server Error (HTTP 500)\n  → ');
    expect(r.uit).not.toContain('second line of gh');
  });

  test('nieuwe-app-script/AC-12 plan is fout at null with --zichtbaarheid private, and only then', () => {
    const fx = fixture({
      gh: (db) => ({ ...db, api: { ...db.api, user: { login: 'tester', plan: { name: null } } } }),
    });
    const prive = preflight(fx, {}, ['--zichtbaarheid', 'private']);
    expect(prive.r.status).toBe(1);
    expect(stapStatus(prive.resultaat, 'plan')).toBe('fout');
    const openbaar = preflight(fx, {}, ['--zichtbaarheid', 'public']);
    expect(openbaar.r.status, openbaar.r.uit).toBe(0);
  });

  test('nieuwe-app-script/AC-12 plan is ok with a known plan and private', () => {
    const { r, resultaat } = preflight(fixture(), {}, ['--zichtbaarheid', 'private']);
    expect(r.status, r.uit).toBe(0);
    expect(stapStatus(resultaat, 'plan')).toBe('ok');
  });

  test('nieuwe-app-script/AC-12 poorten is overgeslagen (exit code 0) with 5173 taken', async () => {
    await luister(5173, '127.0.0.1');
    const { r, resultaat } = preflight(fixture());
    expect(r.status, r.uit).toBe(0);
    expect(stapStatus(resultaat, 'poorten')).toBe('overgeslagen');
    expect(stap(resultaat, 'poorten').melding).toContain('poorten');
  });

  test('nieuwe-app-script/AC-12 slug is fout when ~/code/<slug> exists with another origin', () => {
    const fx = fixture();
    const doel = path.join(fx.home, 'code', 'mijn-app');
    mkdirSync(doel, { recursive: true });
    git(doel, 'init', '-q', '-b', 'main');
    git(doel, 'remote', 'add', 'origin', 'https://github.com/iemand-anders/mijn-app.git');
    const { r, resultaat } = preflight(fx, {}, ['--slug', 'mijn-app']);
    expect(r.status).toBe(1);
    expect(stapStatus(resultaat, 'slug')).toBe('fout');
  });

  test('nieuwe-app-script/AC-12 slug is overgeslagen with the resume message when the origin is <login>/<slug>', () => {
    const fx = fixture({
      gh: (db) => ({
        ...db,
        api: { ...db.api, 'repos/tester/mijn-app': { is_template: false, full_name: 'tester/mijn-app' } },
      }),
    });
    const doel = path.join(fx.home, 'code', 'mijn-app');
    mkdirSync(doel, { recursive: true });
    git(doel, 'init', '-q', '-b', 'main');
    git(doel, 'remote', 'add', 'origin', 'https://github.com/tester/mijn-app.git');
    const { r, resultaat } = preflight(fx, {}, ['--slug', 'mijn-app']);
    expect(r.status, r.uit).toBe(0);
    expect(stapStatus(resultaat, 'slug')).toBe('overgeslagen');
    expect(r.stdout).toContain('· resuming: check SETUP-PROGRESS.md (skipped)');
  });

  test('nieuwe-app-script/AC-12 slug is fout when <login>/<slug> already exists on GitHub and ~/code/<slug> does not exist', () => {
    const fx = fixture({
      gh: (db) => ({
        ...db,
        api: { ...db.api, 'repos/tester/bezet': { is_template: false, full_name: 'tester/bezet' } },
      }),
    });
    const { r, resultaat } = preflight(fx, {}, ['--slug', 'bezet']);
    expect(r.status).toBe(1);
    expect(stapStatus(resultaat, 'slug')).toBe('fout');
  });

  test('nieuwe-app-script/AC-12 an invalid slug is fout, a valid one is not', () => {
    const fx = fixture();
    for (const slug of ['Mijn-App', '1app', 'a--b', 'a_b', 'a'.repeat(51)]) {
      expect(stapStatus(preflight(fx, {}, ['--slug', slug]).resultaat, 'slug'), slug).toBe('fout');
    }
    for (const slug of ['a', 'mijn-app', `a${'b'.repeat(49)}`]) {
      expect(stapStatus(preflight(fx, {}, ['--slug', slug]).resultaat, 'slug'), slug).toBe('ok');
    }
  });

  test('nieuwe-app-script/AC-12 the slug rule equals that of scripts/kit/app-init.mjs', () => {
    const appInit = readFileSync(path.join(ROOT, 'scripts/kit/app-init.mjs'), 'utf8');
    const regel = (tekst: string, naam: string): string | undefined =>
      new RegExp(`^const ${naam} = (.+);$`, 'm').exec(tekst)?.[1];
    for (const naam of ['SLUG', 'MAX_SLUG']) {
      expect(regel(appInit, naam), `app-init.mjs has ${naam}`).toBeDefined();
      expect(regel(bron(), naam), `nieuwe-app.mjs has a copied ${naam}`).toBe(regel(appInit, naam));
    }
  });
});
