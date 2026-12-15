import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { afgeleid, padNiveau, rijFouten, VLOER } from '../../rails/hooks/lib/padtabel.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { codeownersTekst, eersteGoedkeurder, eigenaarVan } from '../../scripts/kit/codeowners.mjs';
import { APP_PAYMENTS, laadAppGlobs, laadLoadConfig, laadSamengevoegd, padenVan } from './app-padtabel-kit';
import { OUD, REPO, nieuw, nieuwePaden, object } from './padtabel-kit';

// Spec app-padtabel (docs/template/specs/app-padtabel.md): `.claude/gates.app.json` extends the path table of the
// template, only adding or tightening. These tests cover the pure merge (rails/hooks/lib/padtabel.mjs), `loadConfig`
// and the role gate on the merged object (AC-1 to AC-3, AC-5, AC-6, AC-9) and the CODEOWNERS text (AC-11).
const RUW = nieuw();
const echt = (): Record<string, unknown> =>
  object(JSON.parse(readFileSync(path.join(REPO, '.claude/gates.json'), 'utf8')));

/** A complete row in the result of `samengevoegd`. */
const rij = (samen: Record<string, unknown>, glob: string): unknown => padenVan(samen)[glob];

describe('app-padtabel/AC-1 merging without and with an app row', () => {
  test('app-padtabel/AC-1: samengevoegd(ruw, null) returns ruw unchanged (deeply equal)', async () => {
    const samen = await laadSamengevoegd();

    expect(samen(RUW, null)).toEqual(RUW);
    expect(samen(echt(), null)).toEqual(echt());
  });

  test('app-padtabel/AC-1: the old shape without an app file stays unchanged (no throw)', async () => {
    const samen = await laadSamengevoegd();

    expect(samen(OUD.ruw, null)).toEqual(OUD.ruw);
  });

  test('app-padtabel/AC-1: padNiveau gives voorReview and besluit-pr on payments/x.ts, with payments/** as the source', async () => {
    const samen = (await laadSamengevoegd())(RUW, APP_PAYMENTS);

    expect(padNiveau('payments/x.ts', samen)).toEqual({
      schrijven: 'voorReview',
      besluit: 'besluit-pr',
      bronnen: { schrijven: ['payments/**'], besluit: ['payments/**'] },
    });
    expect(padNiveau('payments/x.ts', RUW).schrijven).toBe('vrij');
  });

  test('app-padtabel/AC-1: afgeleid has payments/** in gates, voorReview and kritiek, not in altijdVragen', async () => {
    const samen = (await laadSamengevoegd())(RUW, APP_PAYMENTS);
    const lijsten = afgeleid(samen);

    expect(lijsten.gates).toContain('payments/**');
    expect(lijsten.voorReview).toContain('payments/**');
    expect(lijsten.kritiek).toContain('payments/**');
    expect(lijsten.altijdVragen).not.toContain('payments/**');
    // The rest of the derivation does not change.
    const zonder = afgeleid(RUW);
    expect(lijsten.altijdVragen).toEqual(zonder.altijdVragen);
    expect(lijsten.gates).toEqual([...zonder.gates, 'payments/**']);
  });

  test('app-padtabel/AC-1: the template rows stay in order, then the app globs; ruw and app stay untouched', async () => {
    const ruwVoor = structuredClone(RUW);
    const appVoor = structuredClone(APP_PAYMENTS);
    const samen = (await laadSamengevoegd())(RUW, APP_PAYMENTS);

    expect(Object.keys(padenVan(samen))).toEqual([...Object.keys(padenVan(RUW)), 'payments/**']);
    expect({ ...samen, paden: null }).toEqual({ ...RUW, paden: null });
    expect(RUW).toEqual(ruwVoor);
    expect(APP_PAYMENTS).toEqual(appVoor);
  });

  test('app-padtabel/AC-1: a $comment in the app file is allowed and changes nothing', async () => {
    const samen = await laadSamengevoegd();

    expect(samen(RUW, { $comment: 'explanation', ...APP_PAYMENTS })).toEqual(samen(RUW, APP_PAYMENTS));
  });

  test('app-padtabel/AC-1: other keys in the app file are not read and overwrite nothing', async () => {
    const samen = await laadSamengevoegd();
    const uit = samen(RUW, {
      paden: {},
      merge: 'eigenaar',
      autoRunner: false,
      schrijfrecht: { developer: [] },
      onderhoud: { repository: 'x/y' },
      goedkeurders: ['someone'],
      template: 'x',
    });

    expect(uit).toEqual(RUW);
  });
});

describe('app-padtabel/AC-2 the same glob in template and app: per column the strictest', () => {
  test('app-padtabel/AC-2: template src/core/** gate + app src/core/** besluit-pr gives gate and besluit-pr', async () => {
    const samen = (await laadSamengevoegd())(RUW, { paden: { 'src/core/**': { besluit: 'besluit-pr' } } });

    expect(rij(samen, 'src/core/**')).toEqual({ schrijven: 'gate', besluit: 'besluit-pr' });
    expect(padNiveau('src/core/x.ts', samen)).toMatchObject({ schrijven: 'gate', besluit: 'besluit-pr' });
    expect(afgeleid(samen).kritiek).toContain('src/core/**');
    expect(Object.keys(padenVan(samen)).filter((glob) => glob === 'src/core/**')).toHaveLength(1);
  });

  test('app-padtabel/AC-2: app .claude/** {} leaves .claude/** voorReview', async () => {
    const samen = (await laadSamengevoegd())(RUW, { paden: { '.claude/**': {} } });

    expect(padNiveau('.claude/x.json', samen)).toMatchObject({ schrijven: 'voorReview', besluit: 'eigenaar' });
    expect(afgeleid(samen).voorReview).toContain('.claude/**');
  });

  test.each([
    {
      naam: 'tightening schrijven',
      app: { schrijven: 'voorReview' },
      verwacht: { schrijven: 'voorReview', besluit: 'besluit-pr' },
    },
    {
      naam: 'weakening schrijven does not count',
      app: { schrijven: 'gate' },
      verwacht: { schrijven: 'gate', besluit: 'besluit-pr' },
    },
    {
      naam: 'weakening besluit does not count',
      app: { besluit: 'eigenaar' },
      verwacht: { schrijven: 'gate', besluit: 'besluit-pr' },
    },
  ])('app-padtabel/AC-2: docs/adr/** (gate, besluit-pr) with app $naam', async ({ app, verwacht }) => {
    const samen = (await laadSamengevoegd())(RUW, { paden: { 'docs/adr/**': app } });

    expect(rij(samen, 'docs/adr/**')).toEqual(verwacht);
    expect(padNiveau('docs/adr/0001-x.md', samen)).toMatchObject(verwacht);
  });

  test('app-padtabel/AC-2: an app row may never loosen a template row (src/core/** stays at least gate)', async () => {
    const samen = (await laadSamengevoegd())(RUW, { paden: { 'src/core/**': { besluit: 'agent' } } });

    expect(padNiveau('src/core/x.ts', samen).schrijven).toBe('gate');
    expect(padNiveau('src/core/x.ts', samen).besluit).not.toBe('agent');
  });

  test('app-padtabel/AC-2: an unreadable template row plus a valid app row on the same glob gives altijdVragen and besluit-pr', async () => {
    const kapot = nieuw({ ...nieuwePaden(), 'extra/**': { schrijven: 'bestaat-niet' } });
    const samen = (await laadSamengevoegd())(kapot, { paden: { 'extra/**': { schrijven: 'gate' } } });

    expect(padNiveau('extra/x.ts', samen)).toMatchObject({ schrijven: 'altijdVragen', besluit: 'besluit-pr' });
    expect(rij(samen, 'extra/**')).toEqual({ schrijven: 'altijdVragen', besluit: 'besluit-pr' });
  });

  test('app-padtabel/AC-2: a readable row stays readable, also when the merged schrijven is vrij', async () => {
    const paden = { ...nieuwePaden(), 'src/api/app.ts': { besluit: 'eigenaar' } };
    const samen = (await laadSamengevoegd())(nieuw(paden), { paden: { 'src/api/app.ts': { besluit: 'besluit-pr' } } });

    expect(rijFouten(rij(samen, 'src/api/app.ts')).filter((fout) => fout !== 'row without a column')).toEqual([]);
    expect(padNiveau('src/api/app.ts', samen)).toMatchObject({ schrijven: 'vrij', besluit: 'besluit-pr' });
    expect(afgeleid(samen).kritiek).toContain('src/api/app.ts');
    expect(afgeleid(samen).gates).not.toContain('src/api/app.ts');
  });

  test.each([
    { naam: 'a list', app: [] },
    { naam: 'a string', app: 'x' },
    { naam: 'a number', app: 42 },
    { naam: 'without paden', app: {} },
    { naam: 'with paden as a list', app: { paden: [] } },
    { naam: 'with paden as a string', app: { paden: 'x' } },
    { naam: 'with paden null', app: { paden: null } },
  ])('app-padtabel/AC-2: samengevoegd throws when the app file is $naam', async ({ app }) => {
    const samen = await laadSamengevoegd();

    expect(() => samen(RUW, app)).toThrow();
  });

  test('app-padtabel/AC-2: samengevoegd throws for gates.json in the old shape with an app file', async () => {
    const samen = await laadSamengevoegd();

    expect(() => samen(OUD.ruw, APP_PAYMENTS)).toThrow();
  });
});

describe('app-padtabel/AC-3 an app row never loosens anything when read', () => {
  test('app-padtabel/AC-3: besluit agent on a path without a template row gives besluit eigenaar', async () => {
    const samen = (await laadSamengevoegd())(RUW, { paden: { 'payments/**': { besluit: 'agent' } } });

    expect(padNiveau('payments/x.ts', samen)).toMatchObject({ schrijven: 'vrij', besluit: 'eigenaar' });
  });

  test('app-padtabel/AC-3: CODEOWNERS keeps the owner on a path with an app row with besluit agent', async () => {
    const samen = (await laadSamengevoegd())(RUW, { paden: { 'payments/**': { besluit: 'agent' } } });

    expect(eigenaarVan(codeownersTekst(samen, 'bram'), 'payments/x.ts')).toBe('@bram');
  });

  test('app-padtabel/AC-3: an app row with besluit-pr or eigenaar on a src/** path gives the owner back in CODEOWNERS', async () => {
    const samen = (await laadSamengevoegd())(RUW, {
      paden: { 'src/payments/**': { besluit: 'besluit-pr' }, 'src/billing/**': { besluit: 'eigenaar' } },
    });
    const tekst = codeownersTekst(samen, 'bram');

    expect(eigenaarVan(tekst, 'src/payments/x.ts')).toBe('@bram');
    expect(eigenaarVan(tekst, 'src/billing/x.ts')).toBe('@bram');
    expect(eigenaarVan(tekst, 'src/web/x.ts')).toBeNull();
  });

  test.each([
    { naam: 'an unknown value', rij: { schrijven: 'bestaat-niet' } },
    { naam: 'an unknown column', rij: { onbekend: 'gate' } },
    { naam: 'a row that is no object', rij: 'x' },
    { naam: 'a row that is a list', rij: ['gate'] },
  ])(
    'app-padtabel/AC-3: an unreadable app row ($naam) gives altijdVragen and besluit-pr',
    async ({ rij: onleesbaar }) => {
      const samen = (await laadSamengevoegd())(RUW, { paden: { 'payments/**': onleesbaar } });

      expect(padNiveau('payments/x.ts', samen)).toMatchObject({ schrijven: 'altijdVragen', besluit: 'besluit-pr' });
      expect(afgeleid(samen).altijdVragen).toContain('payments/**');
    },
  );

  test('app-padtabel/AC-3: a forbidden altijdVragen in an app row stays altijdVragen (stricter is always possible)', async () => {
    const samen = (await laadSamengevoegd())(RUW, {
      paden: { 'payments/**': { schrijven: 'altijdVragen', besluit: 'besluit-pr' } },
    });

    expect(padNiveau('payments/x.ts', samen)).toMatchObject({ schrijven: 'altijdVragen', besluit: 'besluit-pr' });
  });
});

describe('app-padtabel/AC-5 without an app file nothing changes', () => {
  test('app-padtabel/AC-5: padNiveau per path from git ls-files is equal with and without samengevoegd(ruw, null)', async () => {
    const samen = (await laadSamengevoegd())(echt(), null);
    const bestanden = execFileSync('git', ['ls-files'], { cwd: REPO, encoding: 'utf8' }).split('\n').filter(Boolean);

    expect(bestanden.length).toBeGreaterThan(100);
    expect(
      bestanden.filter((pad) => JSON.stringify(padNiveau(pad, samen)) !== JSON.stringify(padNiveau(pad, echt()))),
    ).toEqual([]);
  });

  test('app-padtabel/AC-5: afgeleid and codeownersTekst are equal with and without samengevoegd(ruw, null)', async () => {
    const samen = (await laadSamengevoegd())(echt(), null);
    const eigenaar = eersteGoedkeurder(echt()) ?? '';

    expect(eigenaar).not.toBe('');
    expect(afgeleid(samen)).toEqual(afgeleid(echt()));
    expect(codeownersTekst(samen, eigenaar)).toBe(codeownersTekst(echt(), eigenaar));
  });

  test('app-padtabel/AC-5: loadConfig with one argument and with null equals the current behavior', async () => {
    const laad = await laadLoadConfig();
    const tekst = readFileSync(path.join(REPO, '.claude/gates.json'), 'utf8');

    expect(laad(tekst)).toEqual(loadConfig(tekst));
    expect(laad(tekst, null)).toEqual(loadConfig(tekst));
  });
});

describe('app-padtabel/AC-6 the floor counts eight paths, with .claude/gates.app.json', () => {
  test('app-padtabel/AC-6: VLOER holds .claude/gates.app.json and counts eight paths', () => {
    expect(VLOER).toContain('.claude/gates.app.json');
    expect(VLOER).toHaveLength(8);
  });

  test('app-padtabel/AC-6: the real .claude/gates.json has its own row altijdVragen and besluit-pr for every floor path', () => {
    const paden = padenVan(echt());

    for (const glob of [...VLOER, '.claude/gates.app.json'])
      expect([glob, paden[glob]]).toEqual([glob, { schrijven: 'altijdVragen', besluit: 'besluit-pr' }]);
  });
});

/** The role gate with a configuration; `.claude/gates.app.json` and `payments/x.ts` do not exist on disk. */
function beslis(config: ReturnType<typeof loadConfig>, file: string, agent?: string) {
  const payload = {
    tool_name: 'Write',
    tool_input: { file_path: `/repo/${file}`, content: 'x\n' },
    ...(agent === undefined ? {} : { agent_type: agent }),
  };
  const decision = decide(payload, {
    root: '/repo',
    cwd: '/repo',
    config,
    read: () => null,
    committed: () => false,
    isDir: () => false,
    branch: 'feat/x',
  });
  if (decision.deny.length > 0) return 'deny';
  return decision.ask.length > 0 ? 'ask' : 'allow';
}

describe('app-padtabel/AC-6 role gate on .claude/gates.app.json', () => {
  test.each([
    { naam: 'the fixture with the floor row', tekst: JSON.stringify(RUW) },
    { naam: 'the real .claude/gates.json', tekst: readFileSync(path.join(REPO, '.claude/gates.json'), 'utf8') },
  ])('app-padtabel/AC-6: $naam: the developer is refused and the main session asks', ({ tekst }) => {
    const config = loadConfig(tekst);

    expect(config.altijdVragen).toContain('.claude/gates.app.json');
    expect(beslis(config, '.claude/gates.app.json', 'developer')).toBe('deny');
    expect(beslis(config, '.claude/gates.app.json')).toBe('ask');
  });

  test.each(['architect', 'tester', 'reviewer', 'docs'])(
    'app-padtabel/AC-6: %s may not write .claude/gates.app.json',
    (rol) => {
      expect(beslis(loadConfig(JSON.stringify(RUW)), '.claude/gates.app.json', rol)).toBe('deny');
    },
  );
});

describe('app-padtabel/AC-9 loadConfig(tekst, appTekst)', () => {
  const GATES = JSON.stringify(RUW);
  const APP = JSON.stringify(APP_PAYMENTS);

  test('app-padtabel/AC-9: loadConfig(tekst) with one argument works as now', async () => {
    const laad = await laadLoadConfig();
    const config = laad(GATES);

    expect(config).toEqual(loadConfig(GATES));
    expect(config.voorReview).not.toContain('payments/**');
  });

  test('app-padtabel/AC-9: loadConfig(tekst, appTekst) merges the app rows into gates, voorReview and kritiek, not into altijdVragen', async () => {
    const laad = await laadLoadConfig();
    const config = laad(GATES, APP);
    const zonder = laad(GATES);

    expect(config.gates).toContain('payments/**');
    expect(config.voorReview).toContain('payments/**');
    expect(config.kritiek).toContain('payments/**');
    expect(config.altijdVragen).not.toContain('payments/**');
    expect({ ...config, gates: [], voorReview: [], kritiek: [] }).toEqual({
      ...zonder,
      gates: [],
      voorReview: [],
      kritiek: [],
    });
  });

  test('app-padtabel/AC-9: invalid JSON in appTekst throws', async () => {
    const laad = await laadLoadConfig();

    expect(() => laad(GATES, '{broken')).toThrow();
    expect(() => laad(GATES, '')).toThrow();
  });

  test('app-padtabel/AC-9: an appTekst without paden throws (the role gate fails closed)', async () => {
    const laad = await laadLoadConfig();

    expect(() => laad(GATES, '{}')).toThrow();
    expect(() => laad(GATES, '[]')).toThrow();
  });

  test('app-padtabel/AC-9: the role gate refuses the developer on an app path with voorReview and asks the main session', async () => {
    const laad = await laadLoadConfig();
    const met = laad(GATES, APP);
    const zonder = laad(GATES);

    expect([beslis(met, 'payments/x.ts', 'developer'), beslis(met, 'payments/x.ts')]).toEqual(['deny', 'ask']);
    expect([beslis(zonder, 'payments/x.ts', 'developer'), beslis(zonder, 'payments/x.ts')]).toEqual(['allow', 'allow']);
  });

  test('app-padtabel/AC-9: an app row cannot loosen: an app row with agent on src/core/** leaves that gate in place', async () => {
    const laad = await laadLoadConfig();
    const config = laad(GATES, JSON.stringify({ paden: { 'src/core/**': { besluit: 'agent' } } }));

    expect(beslis(config, 'src/core/x.ts', 'developer')).toBe(beslis(laad(GATES), 'src/core/x.ts', 'developer'));
  });
});

describe('app-padtabel/AC-11 CODEOWNERS from the merged object', () => {
  test('app-padtabel/AC-11: codeownersTekst on the merged object holds the app row with the owner', async () => {
    const samen = (await laadSamengevoegd())(RUW, APP_PAYMENTS);
    const regels = codeownersTekst(samen, 'bram').split('\n');

    expect(regels.some((regel) => /^\/payments\/\s+@bram$/.test(regel))).toBe(true);
    expect(
      codeownersTekst(RUW, 'bram')
        .split('\n')
        .some((regel) => regel.startsWith('/payments/')),
    ).toBe(false);
    expect(eigenaarVan(codeownersTekst(samen, 'bram'), 'payments/x.ts')).toBe('@bram');
  });

  test('app-padtabel/AC-11: the header of the generated CODEOWNERS also names .claude/gates.app.json', () => {
    const kop = codeownersTekst(RUW, 'bram')
      .split('\n')
      .filter((regel) => regel.startsWith('#'))
      .join('\n');

    expect(kop).toContain('.claude/gates.app.json');
    expect(kop).toContain('.claude/gates.json');
  });
});

describe('app-padtabel appGlobs (origin in feiten.mjs pad)', () => {
  // `appGlobs(app)` gets only the app file; in a green repo it does not overlap the template (check-docs), so they are
  // exactly the keys of `paden`.
  test('app-padtabel/AC-10: appGlobs gives the globs from the app file', async () => {
    const globs = await laadAppGlobs();

    expect(globs(APP_PAYMENTS)).toEqual(['payments/**']);
    expect(
      globs({ paden: { 'payments/**': { besluit: 'eigenaar' }, 'billing/**': { besluit: 'besluit-pr' } } }),
    ).toEqual(['payments/**', 'billing/**']);
    expect(globs({ paden: {} })).toEqual([]);
  });
});
