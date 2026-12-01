import { describe, expect, test } from 'vitest';
import { specStatusGeraakt } from '../../scripts/kit/merge-door.mjs';
import { beoordeelMerge } from '../../scripts/kit/pr-merge.mjs';
import { nieuw, nieuwePaden } from '../rails/padtabel-kit';

// agent-samenvoegen/AC-12: een gewijzigde statusregel van een spec is altijd een eigenaarbesluit. Unit-tests op
// `specStatusGeraakt(item)` (scripts/kit/merge-door.mjs) en via `beoordeelMerge` met een nep-API per endpoint (zoals
// test/scripts/pr-merge-padtabel.test.ts).
const REPO = 'BramLambertJansen/template';
const HEAD = 'a'.repeat(40);
const MAIN = 'b'.repeat(40);
const ACTIONS = 15368;
const VEREIST = ['gate:fast', 'check-core'];
const FILES = `repos/${REPO}/pulls/7/files`;
const NIET_TE_LEZEN = 'de bestanden van de PR of de padtabel op main zijn niet te lezen: de eigenaar voegt samen';
const b64 = (waarde: unknown) => Buffer.from(JSON.stringify(waarde)).toString('base64');

const PATCH_STATUS = '@@ -1,4 +1,4 @@\n ---\n-status: voorstel\n+status: goedgekeurd # #796\n namespace: x';
const PATCH_TEKST = '@@ -10,3 +10,3 @@\n context\n-oude zin\n+nieuwe zin';

describe('agent-samenvoegen/AC-12 specStatusGeraakt (a): de patch', () => {
  test('agent-samenvoegen/AC-12: een toegevoegde status-regel in een spec is geraakt', () => {
    expect(
      specStatusGeraakt({
        filename: 'docs/specs/x.md',
        status: 'modified',
        changes: 2,
        patch: '@@ -1 +1 @@\n+status: voorstel',
      }),
    ).toBe(true);
  });

  test('agent-samenvoegen/AC-12: een verwijderde status-regel is geraakt', () => {
    expect(
      specStatusGeraakt({
        filename: 'docs/specs/x.md',
        status: 'modified',
        changes: 1,
        patch: '@@ -1 +0,0 @@\n-status: gebouwd',
      }),
    ).toBe(true);
  });

  test('agent-samenvoegen/AC-12: een wijziging van status en het commentaar # #<PR> in één patch is geraakt', () => {
    expect(
      specStatusGeraakt({ filename: 'docs/specs/x.md', status: 'modified', changes: 2, patch: PATCH_STATUS }),
    ).toBe(true);
  });

  test('agent-samenvoegen/AC-12: alleen het commentaar # #<PR> op de status-regel wijzigen is geraakt', () => {
    const patch = '@@ -1,3 +1,3 @@\n-status: goedgekeurd # #700\n+status: goedgekeurd # #796\n namespace: x';
    expect(specStatusGeraakt({ filename: 'docs/specs/x.md', status: 'modified', changes: 2, patch })).toBe(true);
  });

  test('agent-samenvoegen/AC-12: de kopregels +++ en --- tellen niet', () => {
    const patch = '--- a/docs/specs/x.md\n+++ b/docs/specs/x.md\n@@ -10,3 +10,3 @@\n-oude zin\n+nieuwe zin';
    expect(specStatusGeraakt({ filename: 'docs/specs/x.md', status: 'modified', changes: 2, patch })).toBe(false);
  });

  test('agent-samenvoegen/AC-12: een status-regel als contextregel (spatie ervoor) telt niet', () => {
    const patch = '@@ -1,4 +1,4 @@\n status: goedgekeurd\n namespace: x\n-oude zin\n+nieuwe zin';
    expect(specStatusGeraakt({ filename: 'docs/specs/x.md', status: 'modified', changes: 2, patch })).toBe(false);
  });

  test('agent-samenvoegen/AC-12: een tekstwijziging zonder status-regel raakt de spec niet', () => {
    expect(specStatusGeraakt({ filename: 'docs/specs/x.md', status: 'modified', changes: 2, patch: PATCH_TEKST })).toBe(
      false,
    );
  });

  test('agent-samenvoegen/AC-12: een status-regel in een niet-.md bestand in een specmap telt niet', () => {
    expect(
      specStatusGeraakt({ filename: 'docs/specs/x.txt', status: 'modified', changes: 1, patch: '+status: voorstel' }),
    ).toBe(false);
  });

  test('agent-samenvoegen/AC-12: een status-regel in een .md buiten de specmappen telt niet', () => {
    expect(
      specStatusGeraakt({ filename: 'docs/adr/0001-x.md', status: 'modified', changes: 1, patch: '+status: voorstel' }),
    ).toBe(false);
    expect(
      specStatusGeraakt({
        filename: 'src/docs/specs/x.md',
        status: 'modified',
        changes: 1,
        patch: '+status: voorstel',
      }),
    ).toBe(false);
  });

  test('agent-samenvoegen/AC-12: docs/template/specs/ telt ook als specmap', () => {
    expect(
      specStatusGeraakt({
        filename: 'docs/template/specs/x.md',
        status: 'modified',
        changes: 1,
        patch: '+status: voorstel',
      }),
    ).toBe(true);
  });

  test('agent-samenvoegen/AC-12: een spec onder een submap van docs/specs/ telt als spec', () => {
    expect(
      specStatusGeraakt({ filename: 'docs/specs/sub/x.md', status: 'added', changes: 1, patch: '+status: voorstel' }),
    ).toBe(true);
  });

  test('agent-samenvoegen/AC-12: previous_filename als specpad met een status-regel in de patch is geraakt', () => {
    const item = {
      filename: 'docs/specs/nieuw.md',
      previous_filename: 'docs/specs/oud.md',
      status: 'renamed',
      changes: 2,
      patch: '-status: voorstel\n+status: goedgekeurd',
    };
    expect(specStatusGeraakt(item)).toBe(true);
  });
});

describe('agent-samenvoegen/AC-12 specStatusGeraakt (b): geen patch', () => {
  test.each([
    ['patch ontbreekt, changes 5', { filename: 'docs/specs/x.md', status: 'modified', changes: 5 }],
    ['patch null, changes 5', { filename: 'docs/specs/x.md', status: 'modified', changes: 5, patch: null }],
    ['patch ontbreekt, changes ontbreekt', { filename: 'docs/specs/x.md', status: 'modified' }],
    ['patch null, changes ontbreekt', { filename: 'docs/specs/x.md', status: 'modified', patch: null }],
    ['patch ontbreekt, changes is de tekst "0"', { filename: 'docs/specs/x.md', status: 'modified', changes: '0' }],
    ['patch ontbreekt, changes null', { filename: 'docs/specs/x.md', status: 'modified', changes: null }],
    [
      'docs/template/specs, patch null, changes 3',
      { filename: 'docs/template/specs/x.md', status: 'modified', changes: 3, patch: null },
    ],
  ])('agent-samenvoegen/AC-12: %s is geraakt', (_naam, item) => {
    expect(specStatusGeraakt(item)).toBe(true);
  });

  test('agent-samenvoegen/AC-12: zonder patch en met changes 0 is een spec niet geraakt', () => {
    expect(specStatusGeraakt({ filename: 'docs/specs/x.md', status: 'modified', changes: 0 })).toBe(false);
    expect(specStatusGeraakt({ filename: 'docs/specs/x.md', status: 'modified', changes: 0, patch: null })).toBe(false);
  });

  test('agent-samenvoegen/AC-12: een niet-spec zonder patch is nooit geraakt', () => {
    expect(specStatusGeraakt({ filename: 'src/web/x.tsx', status: 'modified', changes: 900 })).toBe(false);
    expect(specStatusGeraakt({ filename: 'docs/specs/x.txt', status: 'modified', changes: 900, patch: null })).toBe(
      false,
    );
  });
});

describe('agent-samenvoegen/AC-12 specStatusGeraakt (c): over de specgrens', () => {
  test.each([
    [
      'spec gaat uit docs/specs/ (renamed)',
      { filename: 'docs/archief/x.md', previous_filename: 'docs/specs/x.md', status: 'renamed', changes: 0 },
    ],
    [
      'spec komt in docs/specs/ (renamed)',
      { filename: 'docs/specs/x.md', previous_filename: 'docs/archief/x.md', status: 'renamed', changes: 0 },
    ],
    [
      'spec komt in docs/specs/ (copied)',
      { filename: 'docs/specs/x.md', previous_filename: 'docs/vrij.md', status: 'copied', changes: 0 },
    ],
    [
      'spec gaat uit docs/template/specs/ (copied)',
      { filename: 'docs/vrij.md', previous_filename: 'docs/template/specs/x.md', status: 'copied', changes: 0 },
    ],
    [
      'spec komt in docs/template/specs/ (renamed)',
      { filename: 'docs/template/specs/x.md', previous_filename: 'docs/x.md', status: 'renamed', changes: 0 },
    ],
    [
      'spec wordt een niet-.md (renamed)',
      { filename: 'docs/specs/x.txt', previous_filename: 'docs/specs/x.md', status: 'renamed', changes: 0 },
    ],
  ])('agent-samenvoegen/AC-12: %s met changes 0 is geraakt', (_naam, item) => {
    expect(specStatusGeraakt(item)).toBe(true);
  });

  test('agent-samenvoegen/AC-12: hernoemen binnen docs/specs/ zonder wijziging raakt de spec niet', () => {
    expect(
      specStatusGeraakt({
        filename: 'docs/specs/b.md',
        previous_filename: 'docs/specs/a.md',
        status: 'renamed',
        changes: 0,
      }),
    ).toBe(false);
  });

  test('agent-samenvoegen/AC-12: hernoemen binnen de specmappen (beide kanten spec) zonder wijziging raakt hem niet', () => {
    expect(
      specStatusGeraakt({
        filename: 'docs/template/specs/a.md',
        previous_filename: 'docs/specs/a.md',
        status: 'renamed',
        changes: 0,
      }),
    ).toBe(false);
  });

  test('agent-samenvoegen/AC-12: hernoemen buiten de specmappen raakt niets', () => {
    expect(
      specStatusGeraakt({ filename: 'docs/b.md', previous_filename: 'docs/a.md', status: 'renamed', changes: 0 }),
    ).toBe(false);
  });
});

type Wereld = Record<string, unknown>;

const check = (name: string, sha: string) => ({
  id: 1,
  name,
  head_sha: sha,
  status: 'completed',
  conclusion: 'success',
  app: { id: ACTIONS },
});

function wereld(gates: unknown, files: unknown): Wereld {
  return {
    [`repos/${REPO}/branches/main`]: { commit: { sha: MAIN } },
    [`repos/${REPO}/contents/.claude/gates.json?ref=${MAIN}`]: { content: b64(gates) },
    [`repos/${REPO}/contents/.claude/decisions.json?ref=${MAIN}`]: { content: b64({ requiredChecks: VEREIST }) },
    [`repos/${REPO}/pulls/7`]: {
      state: 'open',
      draft: false,
      base: { ref: 'main' },
      head: { sha: HEAD, repo: { full_name: REPO } },
    },
    [`repos/${REPO}/contents/.claude/gates.app.json?ref=${MAIN}`]: new Error('gh: Not Found (HTTP 404)'),
    [FILES]: files,
    [`repos/${REPO}/commits/${HEAD}/check-runs`]: { check_runs: VEREIST.map((n) => check(n, HEAD)) },
    [`repos/${REPO}/commits/${MAIN}/check-runs?filter=all`]: { check_runs: [check('gate:fast', MAIN)] },
  };
}

function metTelling(w: Wereld) {
  const aanroepen: string[] = [];
  const api = (endpoint: string) => {
    const sleutel = endpoint.replace(/[?&]per_page=100&page=\d+$/, '');
    aanroepen.push(sleutel);
    if (!(sleutel in w)) throw new Error(`onbekend endpoint ${sleutel}`);
    const antwoord = w[sleutel];
    if (antwoord instanceof Error) throw antwoord;
    return antwoord;
  };
  return { api, aanroepen };
}

const redenen = (w: Wereld) => beoordeelMerge(metTelling(w).api, { repo: REPO, nummer: 7, head: HEAD }).redenen;

// App-modus: een padtabel zonder `onderhoud`; `docs/**` heeft besluit agent, dus een spec is voor de padtoets vrij.
const APP = nieuw();
// Template-modus: met `onderhoud` van deze repository, en `docs/specs/**` als eigenaarpad (zoals de spec het noemt).
const TEMPLATE = {
  ...nieuw({ ...nieuwePaden(), 'docs/specs/**': { besluit: 'eigenaar' } }),
  onderhoud: { repository: REPO },
};

const spec = (filename: string, patch: string | null = '+status: goedgekeurd') => ({
  filename,
  status: 'modified',
  changes: 1,
  ...(patch === null ? {} : { patch }),
});

const SPEC_REDEN = (paden: string) => `wijzigt de statusregel van een spec (${paden}): de eigenaar voegt samen`;

describe('agent-samenvoegen/AC-12 beoordeelMerge', () => {
  test('agent-samenvoegen/AC-12: app, alleen een spec met +status: goedgekeurd geeft precies de specreden', () => {
    expect(redenen(wereld(APP, [spec('docs/specs/x.md')]))).toEqual([SPEC_REDEN('docs/specs/x.md')]);
  });

  test('agent-samenvoegen/AC-12: app, een spec zonder statusregel in de patch geeft geen redenen', () => {
    expect(redenen(wereld(APP, [spec('docs/specs/x.md', PATCH_TEKST)]))).toEqual([]);
  });

  test('agent-samenvoegen/AC-12: app, een spec met status als contextregel geeft geen redenen', () => {
    expect(redenen(wereld(APP, [spec('docs/specs/x.md', ' status: goedgekeurd\n+nieuwe zin')]))).toEqual([]);
  });

  test('agent-samenvoegen/AC-12: app, terug naar voorstel en alleen het # #<PR>-commentaar geven ook de specreden', () => {
    const terug = spec('docs/specs/a.md', '-status: gebouwd\n+status: voorstel');
    const commentaar = spec('docs/specs/b.md', '-status: goedgekeurd # #1\n+status: goedgekeurd # #2');
    expect(redenen(wereld(APP, [terug, commentaar]))).toEqual([SPEC_REDEN('docs/specs/a.md, docs/specs/b.md')]);
  });

  test('agent-samenvoegen/AC-12: app, een spec zonder patch (te groot) en changes > 0 geeft de specreden', () => {
    expect(redenen(wereld(APP, [spec('docs/specs/x.md', null)]))).toEqual([SPEC_REDEN('docs/specs/x.md')]);
  });

  test('agent-samenvoegen/AC-12: app, een spec die de map in komt (rename, changes 0) geeft de specreden', () => {
    const item = { filename: 'docs/specs/x.md', previous_filename: 'docs/vrij/x.md', status: 'renamed', changes: 0 };
    expect(redenen(wereld(APP, [item]))).toEqual([SPEC_REDEN('docs/specs/x.md')]);
  });

  test('agent-samenvoegen/AC-12: app, een hernoemde spec binnen docs/specs/ zonder wijziging geeft geen redenen', () => {
    const item = { filename: 'docs/specs/b.md', previous_filename: 'docs/specs/a.md', status: 'renamed', changes: 0 };
    expect(redenen(wereld(APP, [item]))).toEqual([]);
  });

  test('agent-samenvoegen/AC-12: een spec naast vrije code geeft alleen de specreden, met alleen het specpad genoemd', () => {
    const files = [{ filename: 'src/web/x.tsx', status: 'modified', changes: 3, patch: '+x' }, spec('docs/specs/x.md')];
    expect(redenen(wereld(APP, files))).toEqual([SPEC_REDEN('docs/specs/x.md')]);
  });

  test('agent-samenvoegen/AC-12: meer dan vijf specs noemt er vijf en sluit af met , en <n> meer', () => {
    const namen = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((n) => `docs/specs/${n}.md`);
    const uit = redenen(
      wereld(
        APP,
        namen.map((n) => spec(n)),
      ),
    );

    expect(uit).toEqual([SPEC_REDEN(`${namen.slice(0, 5).join(', ')}, en 2 meer`)]);
  });

  test('agent-samenvoegen/AC-12: precies vijf specs noemt ze allemaal zonder , en meer', () => {
    const namen = ['a', 'b', 'c', 'd', 'e'].map((n) => `docs/specs/${n}.md`);

    expect(
      redenen(
        wereld(
          APP,
          namen.map((n) => spec(n)),
        ),
      ),
    ).toEqual([SPEC_REDEN(namen.join(', '))]);
  });

  test('agent-samenvoegen/AC-12: filename wordt ontdubbeld in de volgorde van de lijst', () => {
    const files = [spec('docs/specs/b.md'), spec('docs/specs/a.md'), spec('docs/specs/b.md')];

    expect(redenen(wereld(APP, files))).toEqual([SPEC_REDEN('docs/specs/b.md, docs/specs/a.md')]);
  });

  test('agent-samenvoegen/AC-12: de bestandenlijst wordt precies één keer opgevraagd', () => {
    const { api, aanroepen } = metTelling(wereld(APP, [spec('docs/specs/x.md'), spec('docs/specs/y.md')]));

    beoordeelMerge(api, { repo: REPO, nummer: 7, head: HEAD });

    expect(aanroepen.filter((e) => e.startsWith(`repos/${REPO}/pulls/7/files`))).toEqual([FILES]);
  });

  test('agent-samenvoegen/AC-12: een onleesbare lijst geeft alleen de reden van AC-3, geen specreden', () => {
    const w = wereld(APP, new Error('GitHub is niet leesbaar'));

    expect(redenen(w)).toEqual([NIET_TE_LEZEN]);
  });

  test('agent-samenvoegen/AC-12: een bestand zonder filename geeft alleen de reden van AC-3', () => {
    expect(redenen(wereld(APP, [{ status: 'modified', changes: 1, patch: '+status: voorstel' }]))).toEqual([
      NIET_TE_LEZEN,
    ]);
  });

  test('agent-samenvoegen/AC-12: template, een spec-PR geeft beide redenen: eerst de padtoets, dan de specstatus', () => {
    expect(redenen(wereld(TEMPLATE, [spec('docs/specs/x.md')]))).toEqual([
      'raakt een beschermd pad (docs/specs/x.md): de eigenaar voegt samen',
      SPEC_REDEN('docs/specs/x.md'),
    ]);
  });

  test('agent-samenvoegen/AC-12: template, een spec zonder statusregel geeft alleen de padtoets', () => {
    expect(redenen(wereld(TEMPLATE, [spec('docs/specs/x.md', PATCH_TEKST)]))).toEqual([
      'raakt een beschermd pad (docs/specs/x.md): de eigenaar voegt samen',
    ]);
  });

  test('agent-samenvoegen/AC-12: de specreden komt naast een mislukte check, zonder de schrijfactie van een lege lijst', () => {
    const w = wereld(APP, [spec('docs/specs/x.md')]);
    w[`repos/${REPO}/commits/${HEAD}/check-runs`] = { check_runs: [] };

    const uit = redenen(w);

    expect(uit[0]).toBe(SPEC_REDEN('docs/specs/x.md'));
    expect(uit.length).toBeGreaterThan(1);
  });
});
