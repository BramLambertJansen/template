import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { acItems, acToetsUitGit, geldigeToets } from '../../scripts/kit/ac-toets.mjs';

// Spec ac-toets (docs/template/specs/ac-toets.md), tests vóór de bouw. Verwachte exports van scripts/kit/ac-toets.mjs:
// - acItems(tekst, eigen): { id, regel, tekst }[] — de AC-items van de eigen namespace, tekst genormaliseerd.
// - geldigeToets(tekst): boolean — minstens één `Toets:` met een testpad tussen backticks.
// - acToetsUitGit(root): Violation[] — strikt kanaal; sleutel `docs:ac-toets:<bestand>:<regel>:<AC-n>`.
// GEWIJZIGD (gate-basis/AC-5): `inCi` en `acToetsMeldingen` vervallen; zonder basis is de uitslag altijd rood (lokaal en in CI); de WP13-aanroepen `acToetsUitGit(dir, false)` zijn `acToetsUitGit(dir)`, de AC-7-verwachtingen (met een basis) zijn ongewijzigd.
const root = path.resolve(import.meta.dirname, '../..');
const dirs: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
  expect(r.status, r.stderr).toBe(0);
}

function schrijf(dir: string, bestanden: Record<string, string>) {
  for (const [pad, inhoud] of Object.entries(bestanden)) {
    mkdirSync(path.dirname(path.join(dir, pad)), { recursive: true });
    writeFileSync(path.join(dir, pad), inhoud);
  }
}

const SPEC = 'docs/template/specs/x.md';
const ADR = 'docs/template/adr/0100-proces.md';

function spec(acs: string, status = 'voorstel'): string {
  return `---\nstatus: ${status}\nnamespace: x\n---\n\n# X\n\n## Acceptatiecriteria\n\n${acs}\n\n## Testplan\n`;
}

/** Een repo met `basis` gecommit als origin/main en daarna `head` in de werkmap (getrackt, niet gecommit). */
function repo(basis: Record<string, string>, head: Record<string, string> = {}): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'ac-toets-'));
  dirs.push(dir);
  schrijf(dir, {
    'package.json': JSON.stringify({ scripts: {} }),
    'src/leeg.ts': 'export {};\n',
    '.kit/baseline.json': '{}\n',
    [ADR]: '# 0100 — Proces\n\nStatus: geaccepteerd\n',
    ...basis,
  });
  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'basis');
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  schrijf(dir, head);
  git(dir, 'add', '-A');
  return dir;
}

function sleutels(dir: string): string[] {
  return acToetsUitGit(dir).map((violation) => violation.key);
}

const GELDIG = 'Toets: `test/rails/x.test.ts`';

describe('ac-toets: de pure delen', () => {
  test('ac-toets/AC-1: geldigeToets herkent een testpad en weigert plaatshouder, commando, map en niet-testpad', () => {
    const goed = [
      GELDIG,
      'Toets: `test/rails/x.test.ts` (nieuw)',
      'tekst. Toets: `src/x.test.tsx`',
      'Toets: `e2e/accounts.spec.ts`',
      'Toets: `db/tests/rls.sql`',
      'eerst Toets: `<testbestand>` en dan Toets: `test/x.test.ts`',
      'zonder geldige `Toets:` is wel rood. Toets: `test/rails/x.test.ts`',
    ];
    const fout = [
      'geen veld',
      'Toets: test/x.test.ts',
      'Toets: ``',
      'Toets: `<testbestand>`',
      'Toets: `test/<pad>.test.ts`',
      'Toets: `pnpm test:unit`',
      'Toets: `test/`',
      'Toets: `e2e/`',
      'Toets: `src/x.ts`',
      'noemt `Toets:` als code',
    ];
    expect(goed.filter((tekst) => !geldigeToets(tekst))).toEqual([]);
    expect(fout.filter((tekst) => geldigeToets(tekst))).toEqual([]);
  });

  test('ac-toets/AC-2: acItems leest het hele item met vervolgregels en normaliseert witruimte en merktekens', () => {
    const tekst = [
      '- **x/AC-1** — Eerste regel',
      '  tweede regel met `src/a.ts` (vervallen).',
      '- **x/AC-2** — Los.',
      '',
      '- **andere/AC-3** — Kruisverwijzing.',
      '  - **x/AC-4** — ingesprongen telt niet als item',
    ].join('\n');
    const items = acItems(tekst, new Set(['x']));
    expect(items.map((item) => item.id)).toEqual(['AC-1', 'AC-2']);
    expect(items[0]?.regel).toBe(1);
    expect(items[0]?.tekst).toBe('- **x/AC-1** — Eerste regel tweede regel met `src/a.ts`.');
    expect(acItems('- **x/AC-1** — Eerste\r\n  regel  `a` (nieuw)', new Set(['x']))[0]?.tekst).toBe(
      '- **x/AC-1** — Eerste regel `a`',
    );
  });
});

describe('ac-toets: tegen de merge-base', { timeout: 60_000 }, () => {
  test('ac-toets/AC-1: een nieuwe AC zonder geldige Toets is rood, met een geldige niet', () => {
    const basis = { [SPEC]: spec('- **x/AC-1** — Oud.') };
    const zonder = repo(basis, { [SPEC]: spec('- **x/AC-1** — Oud.\n- **x/AC-2** — Nieuw, Toets: `pnpm test:unit`.') });
    expect(sleutels(zonder)).toEqual([`docs:ac-toets:${SPEC}:11:AC-2`]);
    expect(acToetsUitGit(zonder)[0]?.message).toContain(`${SPEC}:11: AC-2`);
    expect(acToetsUitGit(zonder)[0]?.message).toContain('Toets:');
    const met = repo(basis, { [SPEC]: spec(`- **x/AC-1** — Oud.\n- **x/AC-2** — Nieuw. ${GELDIG} (nieuw)`) });
    expect(sleutels(met)).toEqual([]);
  });

  test('ac-toets/AC-2: een ongewijzigde AC zonder Toets is groen, ook met andere witruimte of een merkteken', () => {
    const oud = '- **x/AC-1** — Leest `src/a.ts` en schrijft.';
    const herschikt = '- **x/AC-1** — Leest `src/a.ts`\n  (vervallen) en   schrijft.';
    const voorbeeld = '- **x/AC-1** — Leest `src/a.ts` (voorbeeld) en schrijft.';
    expect(sleutels(repo({ [SPEC]: spec(oud) }, { [SPEC]: spec(voorbeeld) }))).toEqual([]);
    expect(sleutels(repo({ [SPEC]: spec(oud) }, { [SPEC]: spec(herschikt) }))).toEqual([]);
    const anders = '- **x/AC-1** — Leest `src/a.ts` en verwijdert.';
    expect(sleutels(repo({ [SPEC]: spec(oud) }, { [SPEC]: spec(anders) }))).toEqual([`docs:ac-toets:${SPEC}:10:AC-1`]);
  });

  test('ac-toets/AC-3: een nieuwe spec telt elke AC als nieuw; een hernoemde spec vergelijkt met het oude bestand', () => {
    const nieuw = repo({}, { [SPEC]: spec('- **x/AC-1** — Een.\n- **x/AC-2** — Twee.') });
    expect(sleutels(nieuw)).toEqual([`docs:ac-toets:${SPEC}:10:AC-1`, `docs:ac-toets:${SPEC}:11:AC-2`]);
    const inhoud = spec('- **x/AC-1** — Een met genoeg tekst om als hernoeming te tellen.\n- **x/AC-2** — Twee.');
    const dir = repo({ 'docs/template/specs/oud.md': inhoud });
    git(dir, 'mv', 'docs/template/specs/oud.md', SPEC);
    expect(sleutels(dir)).toEqual([]);
  });

  test('ac-toets/AC-4: vervallen AC, vervallen spec en sjablonen tellen niet; een onbekend ADR wel', () => {
    const vervallen = '- **x/AC-1** — Vervallen door ADR 0100 (proces). Was: iets.';
    expect(sleutels(repo({}, { [SPEC]: spec(vervallen) }))).toEqual([]);
    expect(sleutels(repo({}, { [SPEC]: spec('- **x/AC-1** — Nieuw.', 'vervallen') }))).toEqual([]);
    const sjablonen = {
      'docs/specs/_template.md': spec('- **x/AC-1** — Nieuw.'),
      'docs/template/specs/archief/x.md': spec('- **x/AC-1** — Nieuw.'),
      'docs/notities.md': spec('- **x/AC-1** — Nieuw.'),
    };
    expect(sleutels(repo({}, sjablonen))).toEqual([]);
    const onbekend = '- **x/AC-1** — Vervallen door ADR 9999 (proces). Was: iets.';
    expect(sleutels(repo({}, { [SPEC]: spec(onbekend) }))).toEqual([`docs:ac-toets:${SPEC}:10:AC-1`]);
  });

  test('ac-toets/AC-1: een niet-getrackte spec telt pas na git add', () => {
    const dir = repo({});
    schrijf(dir, { [SPEC]: spec('- **x/AC-1** — Nieuw.') });
    expect(sleutels(dir)).toEqual([]);
    git(dir, 'add', SPEC);
    expect(sleutels(dir)).toEqual([`docs:ac-toets:${SPEC}:10:AC-1`]);
  });

  // GEWIJZIGD (gate-basis/AC-5): zonder basis is ac-toets rood, lokaal en in CI, met de sleutel docs:ac-toets:geen-basis en
  // de tekst uit gate-basis (Hergebruik en UX) achter `ac-toets: `; er is geen "let op"-melding en geen inCi-argument meer.
  test('ac-toets/AC-5: zonder basis is ac-toets rood, lokaal en in CI, en met een leesbare basis niet', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'ac-toets-'));
    dirs.push(dir);
    schrijf(dir, { [SPEC]: spec('- **x/AC-1** — Nieuw.') });
    git(dir, 'init', '-q');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-qm', 'zonder origin');
    for (const ci of ['', 'true']) {
      vi.stubEnv('GITHUB_ACTIONS', ci);
      expect(sleutels(dir)).toEqual(['docs:ac-toets:geen-basis']);
      expect(acToetsUitGit(dir)[0]?.message).toMatch(
        /^ac-toets: geen basis: origin\/main ontbreekt of heeft geen merge-base met HEAD; haal hem op met git fetch origin main \(in CI: fetch-depth: 0\)/,
      );
    }
    vi.unstubAllEnvs();
    expect(sleutels(repo({}))).toEqual([]);
  });
});

function ratchet(dir: string, ...args: string[]) {
  return spawnSync(process.execPath, [path.join(root, 'scripts/kit/ratchet.mjs'), ...args], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 60_000,
    env: { ...process.env, GITHUB_ACTIONS: '' },
  });
}

describe('ac-toets: in de ratchet', { timeout: 60_000 }, () => {
  test('ac-toets/AC-6: strikt rood, ook na ratchet --update, en de baseline krijgt de sleutel niet', () => {
    const dir = repo({}, { [SPEC]: spec('- **x/AC-1** — Nieuw zonder veld.') });
    expect(ratchet(dir, '--update').status).toBe(0);
    const r = ratchet(dir);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(`docs:ac-toets:${SPEC}:10:AC-1`);
    expect(r.stderr).toContain('Komt nooit in');
    expect(readFileSync(path.join(dir, '.kit/baseline.json'), 'utf8')).not.toContain('docs:ac-toets:');
  });

  test('ac-toets/AC-6: los gedraaid geeft de module geen stil groen', () => {
    const r = spawnSync(process.execPath, ['scripts/kit/ac-toets.mjs'], { cwd: root, encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('pnpm ratchet');
  });
});

// AC-7 en AC-8: de `Toets:`-paden van een gebouwd AC (een testbestand noemt `x/AC-n`) die nieuw, gewijzigd of net gebouwd is.
// Sleutels: `docs:ac-toets:<bestand>:<AC-n>:nieuw|bestaat-niet|noemt-niet:<pad>`.
const T_X = 'test/rails/x.test.ts';
const T_Y = 'test/rails/y.test.ts';
const T_WEG = 'test/rails/weg.test.ts';
const noemt = (...ids: string[]) => ids.map((id) => `test('${id}: doet iets', () => {});`).join('\n') + '\n';
const item = (ac: string, toets: string) => `- **x/AC-${ac}** — Doet iets. ${toets}`;
const ACTOETS = /:(?:nieuw|bestaat-niet|noemt-niet):/;

/** De AC-1-sleutels: alles behalve de toetspad-sleutels van AC-7. */
function zonderPaden(dir: string): string[] {
  return sleutels(dir).filter((key) => !ACTOETS.test(key));
}

function paden(dir: string): string[] {
  return acToetsUitGit(dir)
    .map((violation) => violation.key)
    .filter((key) => ACTOETS.test(key));
}

describe('ac-toets: de toetspaden van een gebouwd AC', { timeout: 60_000 }, () => {
  /** Een nieuw item `AC-1` met `toets` in een repo waar `testbestanden` in de werkmap staan en x/AC-1 gebouwd is. */
  function gebouwd(toets: string, testbestanden: Record<string, string> = {}, status = 'voorstel'): string {
    return repo({}, { [SPEC]: spec(item('1', toets), status), [T_X]: noemt('x/AC-1'), ...testbestanden });
  }

  test('ac-toets/AC-7: (nieuw) achter het pad van een gebouwd AC is rood met sleutel :nieuw:<pad>, met bestand, AC en pad in de melding', () => {
    const dir = gebouwd(`Toets: \`${T_X}\` (nieuw)`);
    expect(paden(dir)).toEqual([`docs:ac-toets:${SPEC}:AC-1:nieuw:${T_X}`]);
    const melding = acToetsUitGit(dir).find((violation) => ACTOETS.test(violation.key))?.message ?? '';
    for (const woord of [SPEC, 'AC-1', T_X]) expect(melding).toContain(woord);
    expect(zonderPaden(dir)).toEqual([]);
  });

  test('ac-toets/AC-7: een merkteken op een nieuwe regel (hooguit één regeleinde) telt ook als (nieuw)', () => {
    expect(paden(gebouwd(`Toets: \`${T_X}\`\n  (nieuw)`))).toEqual([`docs:ac-toets:${SPEC}:AC-1:nieuw:${T_X}`]);
  });

  test('ac-toets/AC-7: een pad dat niet bestaat is rood met sleutel :bestaat-niet:<pad>, ook zonder (nieuw)', () => {
    const dir = gebouwd(`Toets: \`${T_WEG}\``);
    expect(paden(dir)).toEqual([`docs:ac-toets:${SPEC}:AC-1:bestaat-niet:${T_WEG}`]);
    const melding = acToetsUitGit(dir).find((violation) => ACTOETS.test(violation.key))?.message ?? '';
    for (const woord of [SPEC, 'AC-1', T_WEG]) expect(melding).toContain(woord);
  });

  test('ac-toets/AC-7: een niet-getrackt bestand telt als niet bestaand', () => {
    const dir = gebouwd(`Toets: \`${T_Y}\``);
    schrijf(dir, { [T_Y]: noemt('x/AC-1') });
    expect(paden(dir)).toEqual([`docs:ac-toets:${SPEC}:AC-1:bestaat-niet:${T_Y}`]);
  });

  test('ac-toets/AC-7: een bestaand pad dat het id niet noemt terwijl een ander testbestand het wel noemt is rood met :noemt-niet:<pad>', () => {
    const dir = gebouwd(`Toets: \`${T_Y}\``, { [T_Y]: noemt('x/AC-2') });
    expect(paden(dir)).toEqual([`docs:ac-toets:${SPEC}:AC-1:noemt-niet:${T_Y}`]);
  });

  test('ac-toets/AC-7: het id telt als heel woord, dus x/AC-10 of een ander voorvoegsel is geen x/AC-1', () => {
    for (const inhoud of [noemt('x/AC-10'), noemt('mijn/x/AC-1'), noemt('y/AC-1')]) {
      expect(paden(gebouwd(`Toets: \`${T_Y}\``, { [T_Y]: inhoud }))).toEqual([
        `docs:ac-toets:${SPEC}:AC-1:noemt-niet:${T_Y}`,
      ]);
    }
  });

  test('ac-toets/AC-7: een pad dat het id als <namespace>/AC-n of <bestandsnaam>/AC-n noemt is groen', () => {
    const inhoud = `docs/template/specs/naam.md\n${noemt('xn/AC-1')}`;
    const basis = (ac: string) =>
      `---\nstatus: voorstel\nnamespace: xn\n---\n\n# X\n\n## Acceptatiecriteria\n\n${ac}\n`;
    const nieuw = 'docs/template/specs/naam.md';
    const dir = repo({}, { [nieuw]: basis(`- **xn/AC-1** — Doet iets. Toets: \`${T_Y}\``), [T_Y]: inhoud });
    expect(paden(dir)).toEqual([]);
    const viaNaam = repo(
      {},
      { [nieuw]: basis(`- **naam/AC-1** — Doet iets. Toets: \`${T_Y}\``), [T_Y]: noemt('naam/AC-1') },
    );
    expect(paden(viaNaam)).toEqual([]);
    const fout = repo(
      {},
      {
        [nieuw]: basis(`- **xn/AC-1** — Doet iets. Toets: \`${T_Y}\``),
        [T_Y]: noemt('naam/AC-2'),
        [T_X]: noemt('xn/AC-1'),
      },
    );
    expect(paden(fout)).toEqual([`docs:ac-toets:${nieuw}:AC-1:noemt-niet:${T_Y}`]);
  });

  test('ac-toets/AC-7: een goed pad met id, zonder (nieuw), is groen', () => {
    expect(paden(gebouwd(`Toets: \`${T_X}\``))).toEqual([]);
  });

  test('ac-toets/AC-7: een pad direct gevolgd door (vervallen) of (voorbeeld) wordt overgeslagen, ook over een regeleinde', () => {
    const toets = [
      `Toets: \`${T_X}\``,
      `Toets: \`${T_WEG}\` (vervallen)`,
      `Toets: \`${T_WEG}\`\n  (voorbeeld)`,
      `Toets: \`${T_Y}\` (vervallen)`,
    ].join(' en ');
    expect(paden(gebouwd(toets, { [T_Y]: noemt('x/AC-2') }))).toEqual([]);
    // Zonder merkteken blijft hetzelfde pad rood.
    expect(paden(gebouwd(`Toets: \`${T_X}\` en Toets: \`${T_WEG}\``))).toEqual([
      `docs:ac-toets:${SPEC}:AC-1:bestaat-niet:${T_WEG}`,
    ]);
  });

  test('ac-toets/AC-7: bij twee paden waarvan één fout is alleen het foute pad rood', () => {
    const dir = gebouwd(`Toets: \`${T_X}\` en Toets: \`${T_WEG}\``);
    expect(paden(dir)).toEqual([`docs:ac-toets:${SPEC}:AC-1:bestaat-niet:${T_WEG}`]);
    const omgekeerd = gebouwd(`Toets: \`${T_Y}\` en Toets: \`${T_X}\``, { [T_Y]: noemt('x/AC-2') });
    expect(paden(omgekeerd)).toEqual([`docs:ac-toets:${SPEC}:AC-1:noemt-niet:${T_Y}`]);
  });

  test("ac-toets/AC-7: plaatshouders, commando's en kale mappen zijn geen toetspad voor AC-7", () => {
    const toets = `Toets: \`<testbestand>\` en Toets: \`pnpm test:unit\` en Toets: \`test/\` en Toets: \`${T_X}\``;
    expect(paden(gebouwd(toets))).toEqual([]);
  });

  test('ac-toets/AC-7: een gewijzigd item van een al gebouwd AC wordt getoetst, een ongewijzigd item niet', () => {
    const basis = { [SPEC]: spec(item('1', `Toets: \`${T_WEG}\``)), [T_X]: noemt('x/AC-1') };
    const gewijzigd = repo(basis, { [SPEC]: spec(`${item('1', `Toets: \`${T_WEG}\``)} Nu anders.`) });
    expect(paden(gewijzigd)).toEqual([`docs:ac-toets:${SPEC}:AC-1:bestaat-niet:${T_WEG}`]);
  });

  test('ac-toets/AC-7: een AC dat op de basis nog niet gebouwd was en nu wel, wordt getoetst ook als de spec zelf niet verandert', () => {
    const tekst = spec(item('1', `Toets: \`${T_X}\` (nieuw)`));
    const dir = repo({ [SPEC]: tekst }, { [T_X]: noemt('x/AC-1') });
    expect(paden(dir)).toEqual([`docs:ac-toets:${SPEC}:AC-1:nieuw:${T_X}`]);
    const metWijziging = repo({ [SPEC]: tekst }, { [T_X]: noemt('x/AC-1'), [SPEC]: `${tekst}\nExtra zin.\n` });
    expect(paden(metWijziging)).toEqual([`docs:ac-toets:${SPEC}:AC-1:nieuw:${T_X}`]);
  });

  test('ac-toets/AC-7: status voorstel of goedgekeurd met een gebouwd AC wordt getoetst', () => {
    for (const status of ['voorstel', 'goedgekeurd']) {
      expect(paden(gebouwd(`Toets: \`${T_X}\` (nieuw)`, {}, status)), status).toEqual([
        `docs:ac-toets:${SPEC}:AC-1:nieuw:${T_X}`,
      ]);
    }
  });

  test('ac-toets/AC-7: elk AC-item apart: AC-1 goed en AC-2 fout geeft alleen AC-2 rood', () => {
    const acs = `${item('1', `Toets: \`${T_X}\``)}\n${item('2', `Toets: \`${T_WEG}\``)}`;
    const dir = repo({}, { [SPEC]: spec(acs), [T_X]: noemt('x/AC-1', 'x/AC-2') });
    expect(paden(dir)).toEqual([`docs:ac-toets:${SPEC}:AC-2:bestaat-niet:${T_WEG}`]);
  });
});

describe('ac-toets: AC-8 wanneer AC-7 zwijgt', { timeout: 60_000 }, () => {
  test('ac-toets/AC-8: een AC dat niet gebouwd is mag (nieuw) en een niet-bestaand pad houden', () => {
    const dir = repo({}, { [SPEC]: spec(item('1', `Toets: \`${T_WEG}\` (nieuw)`)) });
    expect(paden(dir)).toEqual([]);
    expect(zonderPaden(dir)).toEqual([]);
  });

  test('ac-toets/AC-8: een AC dat op de basis al gebouwd was en gelijk genormaliseerd is, geeft geen melding', () => {
    const basis = { [SPEC]: spec(item('1', `Toets: \`${T_WEG}\``)), [T_X]: noemt('x/AC-1') };
    const metMerkteken = spec(item('1', `Toets: \`${T_WEG}\` (nieuw)`));
    expect(paden(repo(basis, { [SPEC]: metMerkteken }))).toEqual([]);
    const andereRegel = `${spec(item('1', `Toets: \`${T_WEG}\``))}\nExtra zin.\n`;
    expect(paden(repo(basis, { [SPEC]: andereRegel }))).toEqual([]);
    // Een ander AC in dezelfde spec dat wel nieuw en gebouwd is, wordt wel getoetst; AC-1 blijft stil.
    const tweede = spec(`${item('1', `Toets: \`${T_WEG}\``)}\n${item('2', `Toets: \`${T_WEG}\``)}`);
    const dir = repo(basis, { [SPEC]: tweede, [T_Y]: noemt('x/AC-2') });
    expect(paden(dir)).toEqual([`docs:ac-toets:${SPEC}:AC-2:bestaat-niet:${T_WEG}`]);
  });

  test('ac-toets/AC-8: een AC dat op de basis niet gebouwd was en nu wel (zelfde tekst) wordt getoetst', () => {
    const tekst = spec(item('1', `Toets: \`${T_WEG}\``));
    const dir = repo({ [SPEC]: tekst, [T_X]: noemt('x/AC-2') }, { [T_Y]: noemt('x/AC-1') });
    expect(paden(dir)).toEqual([`docs:ac-toets:${SPEC}:AC-1:bestaat-niet:${T_WEG}`]);
  });

  test('ac-toets/AC-8: een vervallen AC (ADR) geeft geen melding van AC-7', () => {
    const vervallen = `- **x/AC-1** — Vervallen door ADR 0100 (proces). Was: iets. Toets: \`${T_WEG}\` (nieuw)`;
    const dir = repo({}, { [SPEC]: spec(vervallen), [T_X]: noemt('x/AC-1') });
    expect(paden(dir)).toEqual([]);
    expect(zonderPaden(dir)).toEqual([]);
  });

  test('ac-toets/AC-8: een spec met status vervallen geeft geen melding van AC-7', () => {
    const dir = repo(
      {},
      { [SPEC]: spec(item('1', `Toets: \`${T_WEG}\` (nieuw)`), 'vervallen'), [T_X]: noemt('x/AC-1') },
    );
    expect(paden(dir)).toEqual([]);
  });

  test('ac-toets/AC-8: een item zonder Toets valt onder AC-1 en niet onder AC-7', () => {
    const dir = repo({}, { [SPEC]: spec('- **x/AC-1** — Doet iets zonder veld.'), [T_X]: noemt('x/AC-1') });
    expect(paden(dir)).toEqual([]);
    expect(zonderPaden(dir)).toEqual([`docs:ac-toets:${SPEC}:10:AC-1`]);
  });

  test('ac-toets/AC-8: bestanden buiten SPEC_BESTAND worden niet getoetst door AC-7', () => {
    const buiten = {
      'docs/template/specs/archief/x.md': spec(item('1', `Toets: \`${T_WEG}\` (nieuw)`)),
      [T_X]: noemt('x/AC-1'),
    };
    expect(paden(repo({}, buiten))).toEqual([]);
  });
});

describe('ac-toets: AC-7 bij een hernoemde spec', { timeout: 60_000 }, () => {
  const OUD = 'docs/template/specs/oud.md';
  const vulling = Array.from(
    { length: 8 },
    (_, i) => `- **x/AC-${String(i + 2)}** — Regel ${String(i)} met genoeg tekst.`,
  );
  const inhoud = (eerste: string) => spec([eerste, ...vulling].join('\n'));

  test('ac-toets/AC-7: een hernoemde spec met een AC dat op de basis al gebouwd was en ongewijzigd is, geeft geen melding', () => {
    const dir = repo({ [OUD]: inhoud(item('1', `Toets: \`${T_X}\``)), [T_X]: noemt('x/AC-1') });
    git(dir, 'mv', OUD, SPEC);
    expect(paden(dir)).toEqual([]);
    // Ook met een merkteken erbij (gelijk genormaliseerd) blijft het stil.
    schrijf(dir, { [SPEC]: inhoud(item('1', `Toets: \`${T_X}\` (nieuw)`)) });
    git(dir, 'add', '-A');
    expect(paden(dir)).toEqual([]);
  });

  test('ac-toets/AC-7: een hernoemde spec waarvan het AC nu pas gebouwd wordt en (nieuw) achter het pad heeft is rood :nieuw:', () => {
    const dir = repo({ [OUD]: inhoud(item('1', `Toets: \`${T_X}\``)) });
    git(dir, 'mv', OUD, SPEC);
    schrijf(dir, { [SPEC]: inhoud(item('1', `Toets: \`${T_X}\` (nieuw)`)), [T_X]: noemt('x/AC-1') });
    git(dir, 'add', '-A');
    expect(paden(dir)).toEqual([`docs:ac-toets:${SPEC}:AC-1:nieuw:${T_X}`]);
  });
});
