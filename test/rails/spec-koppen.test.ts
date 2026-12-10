import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { WORDS } from '../../rails/hooks/lib/bilingual.mjs';
import { expectAbsent } from '../support/absence';
import {
  docsKrimp,
  docsViolations,
  KOPPEN_MINI,
  KOPPEN_VOL,
  specKoppenViolations,
} from '../../scripts/kit/check-docs.mjs';

// Spec spec-koppen (docs/template/specs/spec-koppen.md), tests before the build. Entry: `docsKrimp(dir)` (strict
// channel) in a temporary git repo with `refs/remotes/origin/main` as base and the worktree (tracked) as head, plus
// the pure `specKoppenViolations({ file, text, oud })`. Keys: `docs:<bestand>:kop-ontbreekt:<kop>` and
// `...:kop-leeg:<kop>` (<bestand> is the path of the spec, as with `docs:<bestand>:status-gebouwd`).
const root = path.resolve(import.meta.dirname, '../..');
const dirs: string[] = [];
beforeEach(() => {
  vi.stubEnv('GITHUB_ACTIONS', 'false');
});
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
// A list of its own on purpose: the test must not move along with the export (AC-5 tests that separately).
const VOL = [
  'Doel',
  'Rollen en wie wat ziet',
  'Datawijzigingen (met grants)',
  'Routes en foutcodes',
  'Koppeling',
  'Kopieer de vorm van',
  'Hergebruik en UX',
  'Acceptatiecriteria',
  'Randgevallen',
  'Raakt ook',
  'Buiten scope',
  'Testplan',
  'Open vragen',
];
const MINI = [
  'Doel',
  'Rollen en wie wat ziet',
  'Routes en foutcodes',
  'Kopieer de vorm van',
  'Acceptatiecriteria',
  'Hergebruik en UX',
  'Datawijzigingen (met grants)',
  'Open vragen',
];
const AC1 = '- **x/AC-1** — Doet iets. Toets: `test/x.test.ts`';

type Opties = {
  koppen?: readonly string[];
  mini?: boolean;
  ac?: string;
  status?: string;
  inhoud?: Record<string, string>;
};

/** A spec with the given headings, each with content (unless `inhoud` says otherwise). */
function tekst({ koppen = VOL, mini = false, ac = AC1, status = 'voorstel', inhoud = {} }: Opties = {}): string {
  const kop = (naam: string) => `## ${naam}\n\n${naam === 'Acceptatiecriteria' ? ac : (inhoud[naam] ?? 'Inhoud.')}\n`;
  return `---\nstatus: ${status}\nnamespace: x\n${mini ? 'sjabloon: mini\n' : ''}---\n\n# X\n\n${koppen.map(kop).join('\n')}`;
}

/** A repo with `basis` committed as origin/main and then `head` in the worktree (tracked, not committed). */
function repo(basis: Record<string, string>, head: Record<string, string> = {}): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'spec-koppen-'));
  dirs.push(dir);
  schrijf(dir, {
    'package.json': JSON.stringify({ scripts: {} }),
    'src/leeg.ts': 'export {};\n',
    '.kit/baseline.json': '{}\n',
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

const LAAT_WEG = /\blaat\b[^.!?\n]*\bweg\b/i;

/** spec-koppen/AC-5: "weglaten" only as "nooit weglaten" and no "laat ... weg" (shared by the agent and skill tests). */
function geenWeglaten(inhoud: string): void {
  expectAbsent(inhoud, /(?<!nooit )weglaten/i, {
    recognizes: ['weglaten', 'Je mag weglaten', 'altijd weglaten'],
    allows: ['nooit weglaten', 'Nooit weglaten'],
  });
  expectAbsent(inhoud, LAAT_WEG, {
    recognizes: ['laat je weg', 'Laat de kop weg', 'laat het weg'],
    allows: ['laat `goedgekeurd` toe. Weg is kort', 'laat de kop staan'],
  });
}
const KOP_SLEUTEL = /:kop-(?:ontbreekt|leeg):/;

async function sleutels(dir: string): Promise<string[]> {
  return (await docsKrimp(dir)).map((violation) => violation.key).filter((key) => KOP_SLEUTEL.test(key));
}

const ontbreekt = (kop: string, file = SPEC) => `docs:${file}:kop-ontbreekt:${kop}`;
const leeg = (kop: string, file = SPEC) => `docs:${file}:kop-leeg:${kop}`;

function pure(text: string, oud: string | null = null, file = SPEC): string[] {
  return specKoppenViolations({ file, text, oud })
    .map((violation) => violation.key)
    .sort();
}

describe('spec-koppen: AC-1 een ontbrekende kop', { timeout: 60_000 }, () => {
  test('spec-koppen/AC-1: een nieuwe spec zonder een kop van het volledige sjabloon is rood, met spec en kop in de melding', async () => {
    const zonder = VOL.filter((kop) => kop !== 'Koppeling');
    const dir = repo({}, { [SPEC]: tekst({ koppen: zonder }) });
    expect(await sleutels(dir)).toEqual([ontbreekt('Koppeling')]);
    const melding = (await docsKrimp(dir)).find((violation) => violation.key === ontbreekt('Koppeling'))?.message ?? '';
    expect(melding).toContain(SPEC);
    expect(melding).toContain('Koppeling');
    expect(melding).toContain('n.v.t. — reden');
  });

  test('spec-koppen/AC-1: elke ontbrekende kop krijgt een eigen overtreding en een volledige spec is groen', async () => {
    const dir = repo({}, { [SPEC]: tekst({ koppen: ['Doel', 'Acceptatiecriteria'] }) });
    const verwacht = VOL.filter((kop) => kop !== 'Doel' && kop !== 'Acceptatiecriteria').map((kop) => ontbreekt(kop));
    expect((await sleutels(dir)).sort()).toEqual(verwacht.sort());
    expect(await sleutels(repo({}, { [SPEC]: tekst() }))).toEqual([]);
  });

  test('spec-koppen/AC-1: een mini-spec wordt getoetst tegen de mini-koppen, een kop alleen van het volledige sjabloon mag ontbreken', async () => {
    expect(await sleutels(repo({}, { [SPEC]: tekst({ koppen: MINI, mini: true }) }))).toEqual([]);
    const zonderVragen = MINI.filter((kop) => kop !== 'Open vragen');
    const rood = repo({}, { [SPEC]: tekst({ koppen: zonderVragen, mini: true }) });
    expect(await sleutels(rood)).toEqual([ontbreekt('Open vragen')]);
    // Without `sjabloon: mini` the same text is a full spec: then headings are missing.
    const alsVol = await sleutels(repo({}, { [SPEC]: tekst({ koppen: MINI }) }));
    expect(alsVol).toContain(ontbreekt('Koppeling'));
    expect(alsVol).toContain(ontbreekt('Randgevallen'));
  });

  test('spec-koppen/AC-1: een kop telt als regel `## <kop>` met eventueel witruimte erachter, hoofdletters en extra tekst tellen niet', () => {
    const vol = tekst();
    expect(pure(vol.replace('## Doel\n', '## Doel  \n'))).toEqual([]);
    expect(pure(vol.replace('## Doel\n', '## Doel\t\n'))).toEqual([]);
    expect(pure(vol.replace('## Doel\n', '## Doel en scope\n'))).toEqual([ontbreekt('Doel')]);
    expect(pure(vol.replace('## Doel\n', '## doel\n'))).toEqual([ontbreekt('Doel')]);
    expect(pure(vol.replace('## Doel\n', '### Doel\n'))).toEqual([ontbreekt('Doel')]);
    expect(pure(vol.replace('## Doel\n', '#  Doel\n'))).toEqual([ontbreekt('Doel')]);
  });

  test('spec-koppen/AC-1: de volgorde telt niet en een extra kop mag', () => {
    const omgekeerd = tekst({ koppen: [...VOL].reverse() });
    expect(pure(omgekeerd)).toEqual([]);
    expect(pure(tekst({ koppen: [...VOL, 'Eigen extra kop'] }))).toEqual([]);
  });

  test('spec-koppen/AC-1: een kop met regex-tekens (haakjes) wordt letterlijk vergeleken', () => {
    const vervangen = tekst().replace('## Datawijzigingen (met grants)\n', '## Datawijzigingen met grants\n');
    expect(pure(vervangen)).toEqual([ontbreekt('Datawijzigingen (met grants)')]);
    expect(pure(tekst().replace('## Datawijzigingen (met grants)\n', '## Datawijzigingen (met grantsX)\n'))).toEqual([
      ontbreekt('Datawijzigingen (met grants)'),
    ]);
  });

  test('spec-koppen/AC-1: een niet-getrackte nieuwe spec telt pas na git add', async () => {
    const dir = repo({});
    schrijf(dir, { [SPEC]: tekst({ koppen: ['Doel'] }) });
    expect(await sleutels(dir)).toEqual([]);
    git(dir, 'add', SPEC);
    expect((await sleutels(dir)).length).toBe(VOL.length - 1);
  });
});

describe('spec-koppen: AC-2 een lege kop', { timeout: 60_000 }, () => {
  const LEEG = [
    '',
    '\n\n   \n',
    '<!-- iets -->',
    '<!--\nmeer\nregels\n-->',
    '<!-- a -->\n\n<!-- b -->',
    'n.v.t.',
    'n.v.t',
    'N.v.t.',
    'n.v.t. —',
    'n.v.t. -',
    'n.v.t.—',
    'n.v.t. –',
    'n.v.t.:',
    'N.v.t',
    '<!-- c -->\nn.v.t.',
  ];
  const INHOUD = [
    'n.v.t. — geen database.',
    'n.v.t. geen UI',
    '### Subkop\n\nTekst onder een subkop.',
    '| a | b |\n|---|---|',
    '<één zin>',
    '<!-- c -->\nTekst',
    'Gewone tekst.',
  ];

  test('spec-koppen/AC-2: een kop zonder inhoud, met alleen commentaar of met kale n.v.t. is rood', () => {
    const fouten = LEEG.filter((body) => {
      const sleutelsNu = pure(tekst({ inhoud: { Koppeling: body } }));
      return sleutelsNu.length !== 1 || sleutelsNu[0] !== leeg('Koppeling');
    });
    expect(fouten).toEqual([]);
  });

  test('spec-koppen/AC-2: n.v.t. met reden, een subkop met tekst, een tabelkop of een plaatshouder tellen als inhoud', () => {
    const fouten = INHOUD.filter((body) => pure(tekst({ inhoud: { Koppeling: body } })).length > 0);
    expect(fouten).toEqual([]);
  });

  test('spec-koppen/AC-2: de laatste kop van het bestand zonder inhoud is ook leeg', () => {
    const vol = tekst({
      koppen: [...VOL.filter((kop) => kop !== 'Open vragen'), 'Open vragen'],
      inhoud: { 'Open vragen': '' },
    });
    expect(pure(vol)).toEqual([leeg('Open vragen')]);
    expect(pure(`${vol.trimEnd()}\n`)).toEqual([leeg('Open vragen')]);
  });

  test('spec-koppen/AC-2: een lege kop in een nieuwe spec geeft via docsKrimp de sleutel kop-leeg met spec en kop in de melding', async () => {
    const dir = repo({}, { [SPEC]: tekst({ inhoud: { Testplan: '<!-- later -->' } }) });
    expect(await sleutels(dir)).toEqual([leeg('Testplan')]);
    const melding = (await docsKrimp(dir)).find((violation) => violation.key === leeg('Testplan'))?.message ?? '';
    expect(melding).toContain(SPEC);
    expect(melding).toContain('Testplan');
  });

  test('spec-koppen/AC-2: een ontbrekende en een lege kop in één spec geven beide hun eigen sleutel', () => {
    const zonder = VOL.filter((kop) => kop !== 'Koppeling');
    expect(pure(tekst({ koppen: zonder, inhoud: { 'Buiten scope': 'n.v.t.' } }))).toEqual(
      [ontbreekt('Koppeling'), leeg('Buiten scope')].sort(),
    );
  });
});

describe('spec-koppen: AC-3 nieuw of gewijzigd', { timeout: 60_000 }, () => {
  const ZONDER = VOL.filter((kop) => kop !== 'Koppeling' && kop !== 'Testplan');
  const OUD = tekst({ koppen: ZONDER, inhoud: { Doel: 'Zie [de uitleg](docs/a.md).' } });

  test('spec-koppen/AC-3: een bestaande spec die ongewijzigd koppen mist, geeft geen melding', async () => {
    expect(await sleutels(repo({ [SPEC]: OUD }))).toEqual([]);
    expect(pure(OUD, OUD)).toEqual([]);
  });

  test('spec-koppen/AC-3: een bestaande spec met een gewijzigd eigen AC-item is rood voor elke ontbrekende kop', async () => {
    const nu = tekst({
      koppen: ZONDER,
      ac: '- **x/AC-1** — Doet iets anders. Toets: `test/x.test.ts`',
      inhoud: { Doel: 'Zie [de uitleg](docs/a.md).' },
    });
    const dir = repo({ [SPEC]: OUD }, { [SPEC]: nu });
    expect((await sleutels(dir)).sort()).toEqual([ontbreekt('Koppeling'), ontbreekt('Testplan')].sort());
    expect(pure(nu, OUD)).toEqual([ontbreekt('Koppeling'), ontbreekt('Testplan')].sort());
  });

  test('spec-koppen/AC-3: een nieuw AC-item in een bestaande spec telt als gewijzigd, een gewijzigd AC-item van een andere namespace niet', () => {
    const extra = `${AC1}\n- **x/AC-2** — Nieuw. Toets: \`test/x.test.ts\``;
    expect(pure(tekst({ koppen: ZONDER, ac: extra, inhoud: { Doel: 'Zie [de uitleg](docs/a.md).' } }), OUD)).toEqual(
      [ontbreekt('Koppeling'), ontbreekt('Testplan')].sort(),
    );
    const vreemdOud = tekst({ koppen: ZONDER, ac: `${AC1}\n- **andere/AC-1** — Eerst.` });
    const vreemdNu = tekst({ koppen: ZONDER, ac: `${AC1}\n- **andere/AC-1** — Daarna anders.` });
    expect(pure(vreemdNu, vreemdOud)).toEqual([]);
  });

  test('spec-koppen/AC-3: alleen witruimte of een merkteken in een AC-item is geen wijziging (zoals ac-toets/AC-2)', () => {
    const basis = tekst({ koppen: ZONDER, ac: '- **x/AC-1** — Doet iets en nog meer. Toets: `test/x.test.ts`' });
    const herschikt = tekst({
      koppen: ZONDER,
      ac: '- **x/AC-1** — Doet iets\n  en   nog meer. Toets: `test/x.test.ts` (nieuw)',
    });
    const voorbeeld = tekst({
      koppen: ZONDER,
      ac: '- **x/AC-1** (vervallen) — Doet iets en nog meer. Toets: `test/x.test.ts`',
    });
    expect(pure(herschikt, basis)).toEqual([]);
    expect(pure(voorbeeld, basis)).toEqual([]);
  });

  test('spec-koppen/AC-3: alleen een link, pad of zin buiten de AC-items wijzigen geeft geen melding', async () => {
    const nu = tekst({
      koppen: ZONDER,
      inhoud: { Doel: 'Zie [de uitleg](docs/b.md) en `src/nieuw.ts`. Een extra zin.' },
    });
    expect(await sleutels(repo({ [SPEC]: OUD }, { [SPEC]: nu }))).toEqual([]);
    expect(pure(nu, OUD)).toEqual([]);
  });

  test('spec-koppen/AC-3: een gewijzigde verzameling `## `-regels is rood zolang er een kop ontbreekt', async () => {
    const metTestplan = tekst({ koppen: [...ZONDER, 'Testplan'], inhoud: { Doel: 'Zie [de uitleg](docs/a.md).' } });
    const dir = repo({ [SPEC]: OUD }, { [SPEC]: metTestplan });
    expect(await sleutels(dir)).toEqual([ontbreekt('Koppeling')]);
    // Removing a heading changes the set too.
    const vol = tekst();
    const minder = tekst({ koppen: VOL.filter((kop) => kop !== 'Testplan') });
    expect(pure(minder, vol)).toEqual([ontbreekt('Testplan')]);
    expect(pure(vol, vol)).toEqual([]);
    // An extra heading changes the set, but gives no violation by itself.
    expect(pure(tekst({ koppen: [...VOL, 'Extra'] }), vol)).toEqual([]);
  });

  test('spec-koppen/AC-3: een alleen hernoemde spec geeft geen melding, een hernoemde met gewijzigd AC wel', async () => {
    const vulling = Array.from(
      { length: 12 },
      (_, i) => `Regel ${String(i)} met genoeg tekst om als hernoeming te tellen.`,
    ).join('\n\n');
    const basis = tekst({ koppen: ZONDER, inhoud: { Doel: vulling } });
    const oud = 'docs/template/specs/oud.md';
    const stil = repo({ [oud]: basis });
    git(stil, 'mv', oud, SPEC);
    expect(await sleutels(stil)).toEqual([]);
    const gewijzigd = repo({ [oud]: basis });
    git(gewijzigd, 'mv', oud, SPEC);
    schrijf(gewijzigd, { [SPEC]: basis.replace('Doet iets.', 'Doet iets anders.') });
    git(gewijzigd, 'add', '-A');
    expect((await sleutels(gewijzigd)).sort()).toEqual([ontbreekt('Koppeling'), ontbreekt('Testplan')].sort());
  });

  test('spec-koppen/AC-3: een hernoemde spec zonder namespace (ids op de oude naam) met een gewijzigd AC-item is rood bij een ontbrekende kop, zonder AC-wijziging niet', async () => {
    const oudPad = 'docs/template/specs/oud.md';
    const zonderNs = (doet: string) =>
      tekst({
        koppen: ZONDER,
        ac: `- **oud/AC-1** — ${doet}. Toets: \`test/x.test.ts\``,
        inhoud: { Doel: 'Zie de uitleg.' },
      }).replace('namespace: x\n', '');
    const [oud, anders] = [zonderNs('Doet iets'), zonderNs('Doet iets anders')];
    const verwacht = [ontbreekt('Koppeling'), ontbreekt('Testplan')].map((sleutel) => sleutel).sort();
    const pureSleutels = (text: string) =>
      specKoppenViolations({ file: SPEC, text, oud, oudFile: oudPad })
        .map((violation) => violation.key)
        .sort();
    expect(pureSleutels(anders)).toEqual(verwacht);
    expect(pureSleutels(oud)).toEqual([]);
    const vulling = Array.from(
      { length: 12 },
      (_, i) => `Regel ${String(i)} met genoeg tekst om als hernoeming te tellen.`,
    );
    const [basis, basisAnders] = [oud, anders].map((t) => t.replace('Zie de uitleg.', vulling.join('\n\n')));
    const stil = repo({ [oudPad]: basis ?? '' });
    git(stil, 'mv', oudPad, SPEC);
    expect(await sleutels(stil)).toEqual([]);
    const gewijzigd = repo({ [oudPad]: basis ?? '' });
    git(gewijzigd, 'mv', oudPad, SPEC);
    schrijf(gewijzigd, { [SPEC]: basisAnders ?? '' });
    git(gewijzigd, 'add', '-A');
    expect((await sleutels(gewijzigd)).sort()).toEqual(verwacht);
  });

  test('spec-koppen/AC-3: een spec met status vervallen geeft nooit een melding, ook niet als nieuw', async () => {
    const dir = repo({}, { [SPEC]: tekst({ koppen: ['Doel'], status: 'vervallen' }) });
    expect(await sleutels(dir)).toEqual([]);
    expect(pure(tekst({ koppen: ['Doel'], status: 'vervallen' }))).toEqual([]);
    expect(pure(tekst({ koppen: ['Doel'], status: 'voorstel' })).length).toBeGreaterThan(0);
  });

  test('spec-koppen/AC-3: bestanden buiten SPEC_BESTAND (_template, _mini, archief, andere map) worden niet getoetst', async () => {
    const kaal = tekst({ koppen: ['Doel'] });
    const dir = repo(
      {},
      {
        'docs/specs/_template.md': kaal,
        'docs/specs/_mini.md': kaal,
        'docs/template/specs/archief/y.md': kaal,
        'docs/notities.md': kaal,
        'docs/specs/sub/z.md': kaal,
      },
    );
    expect(await sleutels(dir)).toEqual([]);
    // A spec in docs/specs/ (app) does count.
    expect((await sleutels(repo({}, { 'docs/specs/y.md': kaal }))).length).toBeGreaterThan(0);
  });

  test('spec-koppen/AC-3: zonder merge-base met origin/main toetst de regel niets', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'spec-koppen-'));
    dirs.push(dir);
    schrijf(dir, { [SPEC]: tekst({ koppen: ['Doel'] }) });
    git(dir, 'init', '-q');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-qm', 'zonder origin');
    expect(await sleutels(dir)).toEqual([]);
  });
});

describe('spec-koppen: AC-4 strikt kanaal', { timeout: 60_000 }, () => {
  const kaal = () => repo({}, { [SPEC]: tekst({ koppen: VOL.filter((kop) => kop !== 'Koppeling') }) });

  test('spec-koppen/AC-4: de overtreding komt uit docsKrimp en niet uit docsViolations (de baseline)', async () => {
    const dir = kaal();
    expect(await sleutels(dir)).toEqual([ontbreekt('Koppeling')]);
    const baseline = (await docsViolations(dir)).map((violation) => violation.key);
    expect(baseline.filter((key) => KOP_SLEUTEL.test(key))).toEqual([]);
  });

  test('spec-koppen/AC-4: pnpm ratchet is rood, ook na ratchet --update, en de baseline krijgt de sleutel niet', () => {
    const dir = kaal();
    const draai = (...args: string[]) =>
      spawnSync(process.execPath, [path.join(root, 'scripts/kit/ratchet.mjs'), ...args], {
        cwd: dir,
        encoding: 'utf8',
        timeout: 60_000,
        env: { ...process.env, GITHUB_ACTIONS: '' },
      });
    expect(draai('--update').status).toBe(0);
    const r = draai();
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(ontbreekt('Koppeling'));
    expect(readFileSync(path.join(dir, '.kit/baseline.json'), 'utf8')).not.toContain('kop-ontbreekt');
  });
});

describe('spec-koppen: AC-5 de sjablonen', () => {
  const lees = (pad: string) => readFileSync(path.join(root, pad), 'utf8');
  const koppen = (inhoud: string) => [...inhoud.matchAll(/^## (.+?)\s*$/gm)].map((match) => match[1] ?? '');
  const VOLLE = ['docs/specs/_template.md', 'scripts/kit/templates/spec.md.tmpl'];
  const ALLE = [...VOLLE, 'docs/specs/_mini.md'];
  // The English name of each Dutch heading, from the pairs of concept `specHeading` (rails/hooks/lib/bilingual.mjs).
  const engels = (koppenLijst: readonly string[]) =>
    koppenLijst.map((kop) => WORDS.specHeading?.pairs.find(([dutch]) => dutch === kop)?.[1] ?? kop);

  // CHANGED (spec-koppen/AC-5, english-conversion-strings/AC-31): the templates carry the English headings since part Y;
  // the set is compared with the English names of KOPPEN_VOL and KOPPEN_MINI (the lists stay Dutch in the code).
  // AC text holds: the reader reads the heading pair of the shared word table, so the headings are still those lists.
  test('spec-koppen/AC-5: KOPPEN_VOL is als verzameling gelijk aan de koppen van _template.md en spec.md.tmpl', () => {
    for (const pad of VOLLE)
      expect([...new Set(koppen(lees(pad)))].sort(), pad).toEqual(engels([...KOPPEN_VOL]).sort());
    expect([...KOPPEN_VOL].sort()).toEqual([...VOL].sort());
  });

  // CHANGED (spec-koppen/AC-5, english-conversion-strings/AC-31): as above, for the mini template. AC text holds: the
  // English heading is the pair of the Dutch one in the shared word table.
  test('spec-koppen/AC-5: KOPPEN_MINI is als verzameling gelijk aan de koppen van _mini.md', () => {
    expect([...new Set(koppen(lees('docs/specs/_mini.md')))].sort()).toEqual(engels([...KOPPEN_MINI]).sort());
    expect([...KOPPEN_MINI].sort()).toEqual([...MINI].sort());
  });

  // CHANGED (spec-koppen/AC-5, english-conversion-strings/AC-31): the templates are English; "n.v.t. — reden" becomes
  // "n/a — reason" and English absence assertions stand beside the Dutch ones. AC text holds: "n/a" is the pair of
  // "n.v.t." in the shared word table and the templates still never propose leaving a heading out.
  test('spec-koppen/AC-5: no template says "weglaten", "laat ... weg", "omit" or "leave ... out", each names "n/a — reason"', () => {
    for (const pad of ALLE) {
      const inhoud = lees(pad);
      expectAbsent(inhoud, /weglaten/i, { recognizes: ['weglaten', 'Weglaten'] });
      expectAbsent(inhoud, LAAT_WEG, {
        recognizes: ['laat je weg', 'Laat de kop weg', 'laat het weg'],
        allows: ['laat `goedgekeurd` toe. Weg is kort', 'laat de kop staan'],
      });
      expectAbsent(inhoud, /\bomit/i, { recognizes: ['omit', 'Omit', 'You may omit'] });
      expectAbsent(inhoud, /\bleave\b[^.!?\n]*\bout\b/i, {
        recognizes: ['leave it out', 'Leave the heading out', 'leave out'],
        allows: ['leave the heading in place', 'out of scope'],
      });
      expect(inhoud, pad).toContain('n/a — reason');
    }
  });

  // GEWIJZIGD (english-conversion-rulebook/AC-14): the shared loop is split per file; the agent instruction is English
  // ("n/a — reason" and English absence assertions beside the Dutch ones).
  test('spec-koppen/AC-5 english-conversion-rulebook/AC-14: architect.md names "n/a — reason", says "omit" only as "never omit" and has no "leave ... out"', () => {
    const inhoud = lees('.claude/agents/architect.md');
    expect(inhoud).toContain('n/a — reason');
    geenWeglaten(inhoud);
    expectAbsent(inhoud, /(?<!never )\bomit/i, {
      recognizes: ['omit', 'You may omit', 'always omit'],
      allows: ['never omit', 'Never omit'],
    });
    expectAbsent(inhoud, /\bleave\b[^.!?\n]*\bout\b/i, {
      recognizes: ['leave it out', 'Leave the heading out', 'leave out'],
      allows: ['leave the heading in place', 'out of scope'],
    });
  });

  // GEWIJZIGD (english-conversion-rulebook/AC-16): the spec skill is English ("n/a — reason" and English absence
  // assertions beside the Dutch ones).
  test('spec-koppen/AC-5 english-conversion-rulebook/AC-16: the spec skill names "n/a — reason", says "omit" only as "never omit" and has no "leave ... out"', () => {
    const inhoud = lees('.claude/skills/spec/SKILL.md');
    expect(inhoud).toContain('n/a — reason');
    geenWeglaten(inhoud);
    expectAbsent(inhoud, /(?<!never )\bomit/i, {
      recognizes: ['omit', 'You may omit', 'always omit'],
      allows: ['never omit', 'Never omit'],
    });
    expectAbsent(inhoud, /\bleave\b[^.!?\n]*\bout\b/i, {
      recognizes: ['leave it out', 'Leave the heading out', 'leave out'],
      allows: ['leave the heading in place', 'out of scope'],
    });
  });

  // CHANGED (spec-koppen/AC-5, english-conversion-strings/AC-31): the red case renames the English heading and compares
  // with the English names, so it is not green merely because the template is English. AC text holds: the check still
  // sees a template that misses a heading.
  test('spec-koppen/AC-5: de toets ziet een sjabloon dat een kop mist of weglaten voorstelt', () => {
    const kaal = lees('docs/specs/_template.md').replace('## Integration', '## Integration and more');
    expect(kaal).not.toBe(lees('docs/specs/_template.md'));
    expect([...new Set(koppen(kaal))].sort()).not.toEqual(engels([...KOPPEN_VOL]).sort());
  });
});
