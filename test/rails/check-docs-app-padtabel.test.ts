import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
import { codeownersTekst } from '../../scripts/kit/codeowners.mjs';
import { NIEUW_ALTIJD_VRAGEN, nieuw, nieuwePaden, object, repo } from './padtabel-kit';

// check-docs on the app file (spec app-padtabel, Design "check-docs, new rules"): key `docs:gates-app:<…>`, text
// after `.claude/gates.app.json: `. Only a tracked app file counts; the mirrors (CODEOWNERS and the Edit ask) and the
// write access run on the merged object.
const APP = '.claude/gates.app.json';
const MELDING = `${APP}: `;
const PADEN = '.claude/gates.json: paden.';

interface Opzet {
  /** the gates.json of the repo (default `nieuw()`) */
  gates?: Record<string, unknown>;
  /** the text of the app file; missing: there is no app file */
  app?: string | object;
  /** tracked in git (default) or only in the worktree */
  getrackt?: boolean;
  /** CODEOWNERS contains the app rows (default) or is generated from the gates.json alone */
  codeownersMetApp?: boolean;
  ask?: string[];
}

const tekstVan = (app: string | object): string => (typeof app === 'string' ? app : JSON.stringify(app, null, 2));

/** The gates.json with the rows of the app file added, as the CODEOWNERS derivation sees them for a sound app file. */
function metAppRijen(gates: Record<string, unknown>, app: string | object): Record<string, unknown> {
  const parsed: unknown = JSON.parse(tekstVan(app));
  const rijen = typeof parsed === 'object' && parsed !== null && 'paden' in parsed ? object(parsed.paden) : {};
  return { ...gates, paden: { ...object(gates['paden']), ...rijen } };
}

/** CODEOWNERS for gates plus app rows, or null if not derivable (an invalid file or a glob GitHub reads otherwise). */
function codeownersVoor(gates: Record<string, unknown>, app: string | object): string | null {
  try {
    return codeownersTekst(metAppRijen(gates, app), 'eigenaar');
  } catch {
    return null;
  }
}

/** A temporary git repo for `docsViolations` with (optionally) an app file. */
function appRepo({ gates = nieuw(), app, getrackt = true, codeownersMetApp = true, ask }: Opzet = {}): string {
  const root = repo({ gatesTekst: JSON.stringify(gates), ...(ask === undefined ? {} : { ask }) });
  if (app === undefined) return root;
  mkdirSync(path.join(root, '.claude'), { recursive: true });
  writeFileSync(path.join(root, APP), tekstVan(app));
  const tekst = codeownersMetApp ? codeownersVoor(gates, app) : null;
  if (tekst !== null) writeFileSync(path.join(root, '.github/CODEOWNERS'), tekst);
  if (getrackt) execFileSync('git', ['add', '-A'], { cwd: root });
  return root;
}

async function lijst(opzet: Opzet): Promise<{ key: string; message: string }[]> {
  return docsViolations(appRepo(opzet));
}

const appMeldingen = (uitslag: { key: string; message: string }[]) =>
  uitslag.filter((v) => v.message.startsWith(MELDING));
const berichten = (uitslag: { key: string; message: string }[]) => uitslag.map((v) => v.message);

const GELDIG = { paden: { 'payments/**': { schrijven: 'voorReview', besluit: 'besluit-pr' } } };

describe('app-padtabel/AC-4 a valid app file', () => {
  test('app-padtabel/AC-4: green when .claude/settings.json (ask) and CODEOWNERS match', async () => {
    const uitslag = await lijst({ app: GELDIG, ask: NIEUW_ALTIJD_VRAGEN });

    expect(appMeldingen(uitslag)).toEqual([]);
    expect(uitslag.filter((v) => /^docs:(?:gates-app|spiegel|paden|schrijfrecht):/.test(v.key))).toEqual([]);
  });

  test('app-padtabel/AC-4: a $comment beside paden is allowed', async () => {
    const uitslag = await lijst({ app: { $comment: 'our payments module', ...GELDIG } });

    expect(appMeldingen(uitslag)).toEqual([]);
  });

  test('app-padtabel/AC-4: CODEOWNERS without the app row is red (docs:spiegel:codeowners)', async () => {
    const uitslag = await lijst({ app: GELDIG, codeownersMetApp: false });

    expect(uitslag.map((v) => v.key)).toContain('docs:spiegel:codeowners');
    expect(berichten(uitslag).join('\n')).toContain('payments');
  });

  test('app-padtabel/AC-4: without an app file there are no reports about the app file and CODEOWNERS is green', async () => {
    const uitslag = await lijst({});

    expect(uitslag.filter((v) => /^docs:(?:gates-app|spiegel|paden|schrijfrecht):/.test(v.key))).toEqual([]);
  });

  test('app-padtabel/AC-4: an app file that is not tracked does not count (not even when it is invalid)', async () => {
    const uitslag = await lijst({
      app: { paden: { 'src/core/**': { besluit: 'agent' } }, merge: 'x' },
      getrackt: false,
      codeownersMetApp: false,
    });

    expect(appMeldingen(uitslag)).toEqual([]);
    expect(uitslag.filter((v) => v.key.startsWith('docs:gates-app:'))).toEqual([]);
  });
});

describe('app-padtabel/AC-4 the shape of the file', () => {
  test.each(['merge', 'autoRunner', 'schrijfrecht', 'onderhoud', 'goedkeurders', 'template', 'testpaden', 'unknown'])(
    'app-padtabel/AC-4: unknown key %s is red',
    async (sleutel) => {
      const uitslag = await lijst({ app: { ...GELDIG, [sleutel]: 'x' } });

      expect(berichten(uitslag)).toContain(`${MELDING}unexpected key name ${sleutel}`);
      expect(uitslag.find((v) => v.message === `${MELDING}unexpected key name ${sleutel}`)?.key).toMatch(
        /^docs:gates-app:/,
      );
    },
  );

  test.each([
    { naam: 'a list', app: { paden: [] } },
    { naam: 'a text', app: { paden: 'x' } },
    { naam: 'null', app: { paden: null } },
    { naam: 'absent', app: { $comment: 'empty' } },
  ])('app-padtabel/AC-4: paden is $naam: paden is no object', async ({ app }) => {
    const uitslag = await lijst({ app });

    expect(berichten(uitslag)).toContain(`${MELDING}paden is no object`);
    expect(uitslag.find((v) => v.message === `${MELDING}paden is no object`)?.key).toMatch(/^docs:gates-app:/);
  });
});

describe('app-padtabel/AC-4 the row rules (equal to those of .claude/gates.json)', () => {
  test.each([
    { naam: 'an unknown column', rij: { kolom: 'gate' }, melding: 'unknown key kolom' },
    { naam: 'an unknown value for schrijven', rij: { schrijven: 'heavy' }, melding: 'unknown value heavy' },
    { naam: 'an unknown value for besluit', rij: { besluit: 'everyone' }, melding: 'unknown value everyone' },
    { naam: 'a row without a column', rij: {}, melding: 'row without a column' },
  ])('app-padtabel/AC-4: $naam is red', async ({ rij, melding }) => {
    const uitslag = await lijst({ app: { paden: { 'payments/**': rij } } });

    expect(berichten(uitslag)).toContain(`${MELDING}paden.payments/**: ${melding}`);
    expect(uitslag.find((v) => v.message === `${MELDING}paden.payments/**: ${melding}`)?.key).toMatch(
      /^docs:gates-app:/,
    );
  });

  test('app-padtabel/AC-4: a key !x/** is red', async () => {
    const uitslag = await lijst({ app: { paden: { '!x/**': { schrijven: 'gate' } } } });

    expect(berichten(uitslag)).toContain(`${MELDING}paden.!x/**: a glob does not start with !`);
  });

  test('app-padtabel/AC-4: the same key twice in the raw text is red', async () => {
    const tekst = [
      '{',
      '  "paden": {',
      '    "payments/**": { "schrijven": "gate" },',
      '    "payments/**": { "schrijven": "voorReview" }',
      '  }',
      '}',
    ].join('\n');
    const uitslag = await lijst({ app: tekst });

    expect(berichten(uitslag)).toContain(`${MELDING}paden.payments/**: duplicate key`);
  });
});

describe('app-padtabel/AC-4 what an app row may not do', () => {
  test.each([{ rij: { schrijven: 'altijdVragen', besluit: 'besluit-pr' } }, { rij: { schrijven: 'altijdVragen' } }])(
    'app-padtabel/AC-4: altijdVragen ($rij) is possible only in the template',
    async ({ rij }) => {
      const uitslag = await lijst({ app: { paden: { 'payments/**': rij } } });

      expect(berichten(uitslag)).toContain(
        `${MELDING}paden.payments/**: altijdVragen is possible only in the template (floor and ask mirror); use voorReview with besluit-pr`,
      );
    },
  );

  test('app-padtabel/AC-4: besluit agent is possible only in the template, also without schrijven', async () => {
    const uitslag = await lijst({ app: { paden: { 'payments/**': { besluit: 'agent' } } } });

    expect(berichten(uitslag)).toContain(`${MELDING}paden.payments/**: besluit agent is possible only in the template`);
  });

  test.each(['gate', 'voorReview'])(
    'app-padtabel/AC-4: schrijven %s with besluit agent: only the agent rule, not the coherence rule of the template',
    async (schrijven) => {
      const uitslag = await lijst({ app: { paden: { 'payments/**': { schrijven, besluit: 'agent' } } } });
      const meldingen = berichten(appMeldingen(uitslag));

      expect(meldingen).toContain(`${MELDING}paden.payments/**: besluit agent is possible only in the template`);
      expect(meldingen.filter((m) => m.includes(`schrijven ${schrijven} with besluit agent`))).toEqual([]);
    },
  );

  test('app-padtabel/AC-4: a glob that is already in .claude/gates.json is red (narrow it with an own glob)', async () => {
    const uitslag = await lijst({ app: { paden: { 'src/core/**': { besluit: 'besluit-pr' } } } });

    expect(berichten(uitslag)).toContain(
      `${MELDING}paden.src/core/**: is already in .claude/gates.json; narrow it with an own glob`,
    );
  });

  test('app-padtabel/AC-2: the same glob in template and app is red with is already in .claude/gates.json', async () => {
    const uitslag = await lijst({ app: { paden: { '.claude/**': {}, 'docs/adr/**': { schrijven: 'voorReview' } } } });

    expect(berichten(uitslag)).toEqual(
      expect.arrayContaining([
        `${MELDING}paden..claude/**: is already in .claude/gates.json; narrow it with an own glob`,
        `${MELDING}paden.docs/adr/**: is already in .claude/gates.json; narrow it with an own glob`,
      ]),
    );
  });

  test('app-padtabel/AC-4: an app file in the template itself (onderhoud.repository) is red', async () => {
    const gates = { ...nieuw(), onderhoud: { repository: 'acme/template' } };
    const uitslag = await lijst({ gates, app: GELDIG });

    expect(berichten(uitslag)).toContain(
      `${MELDING}exists in the template itself (onderhoud.repository is in .claude/gates.json); app rows belong in an app`,
    );
  });

  test('app-padtabel/AC-4: without onderhoud.repository (an app) the same report is absent', async () => {
    const uitslag = await lijst({ app: GELDIG });

    expect(berichten(uitslag).filter((m) => m.includes('exists in the template itself'))).toEqual([]);
  });
});

describe('app-padtabel/AC-4 the mirrors and the write access on the merged object', () => {
  test('app-padtabel/AC-4: an app row that overlaps the write access of a role is red (padtabel/AC-8)', async () => {
    const gates = { ...nieuw(), schrijfrecht: { ...object(nieuw()['schrijfrecht']), architect: ['payments/**'] } };
    const uitslag = await lijst({ gates, app: { paden: { 'payments/**': { schrijven: 'gate' } } } });

    expect(
      berichten(uitslag).filter((m) =>
        m.includes('schrijfrecht of architect (payments/**) overlaps with gate payments/**'),
      ),
    ).toHaveLength(1);
  });

  test('app-padtabel/AC-4: without an app row that write access of the architect is no overlap', async () => {
    const gates = { ...nieuw(), schrijfrecht: { ...object(nieuw()['schrijfrecht']), architect: ['payments/**'] } };
    const uitslag = await lijst({ gates });

    expect(berichten(uitslag).filter((m) => m.includes('schrijfrecht of architect'))).toEqual([]);
  });

  test('app-padtabel/AC-4: an app glob that CODEOWNERS cannot express reports .claude/gates.app.json and not .claude/gates.json', async () => {
    const glob = 'payments/[ab]/**';
    const uitslag = await lijst({
      app: { paden: { [glob]: { schrijven: 'voorReview', besluit: 'besluit-pr' } } },
      codeownersMetApp: false,
    });
    const lijstTekst = berichten(uitslag);

    expect(lijstTekst.some((m) => m.includes(`.claude/gates.app.json: paden.${glob}:`))).toBe(true);
    expect(lijstTekst.filter((m) => m.includes(`.claude/gates.json: paden.${glob}:`))).toEqual([]);
  });

  test('app-padtabel/AC-4: a glob that CODEOWNERS cannot express in gates.json keeps reporting .claude/gates.json', async () => {
    const gates = nieuw({ ...nieuwePaden(), 'payments/[ab]/**': { schrijven: 'voorReview' } });
    const uitslag = await lijst({ gates });

    expect(berichten(uitslag).some((m) => m.includes('.claude/gates.json: paden.payments/[ab]/**:'))).toBe(true);
    expect(berichten(uitslag).filter((m) => m.includes('.claude/gates.app.json'))).toEqual([]);
  });
});

describe('app-padtabel/AC-6 the floor in check-docs', () => {
  const GLOB = '.claude/gates.app.json';
  const metPaden = (paden: Record<string, unknown>) => JSON.stringify(nieuw(paden));

  test('app-padtabel/AC-6: without the row .claude/gates.app.json check-docs is red', async () => {
    const paden = Object.fromEntries(Object.entries(nieuwePaden()).filter(([glob]) => glob !== GLOB));
    const uitslag = await docsViolations(repo({ gatesTekst: metPaden(paden) }));

    expect(berichten(uitslag)).toContain(`${PADEN}${GLOB}: floor: needs altijdVragen and besluit-pr`);
  });

  test.each([
    ['voorReview', 'besluit-pr'],
    ['altijdVragen', 'eigenaar'],
    ['gate', 'besluit-pr'],
  ])('app-padtabel/AC-6: the row with %s and %s is below the floor: red', async (schrijven, besluit) => {
    const uitslag = await docsViolations(
      repo({ gatesTekst: metPaden({ ...nieuwePaden(), [GLOB]: { schrijven, besluit } }) }),
    );

    expect(berichten(uitslag)).toContain(`${PADEN}${GLOB}: floor: needs altijdVragen and besluit-pr`);
  });

  test('app-padtabel/AC-6: the floor counts only an own row: .claude/** with altijdVragen does not cover the app file', async () => {
    const rest = Object.fromEntries(Object.entries(nieuwePaden()).filter(([glob]) => glob !== GLOB));
    const paden = { ...rest, '.claude/**': { schrijven: 'altijdVragen', besluit: 'besluit-pr' } };
    const uitslag = await docsViolations(repo({ gatesTekst: metPaden(paden) }));

    expect(berichten(uitslag)).toContain(`${PADEN}${GLOB}: floor: needs altijdVragen and besluit-pr`);
  });

  test('app-padtabel/AC-6: with the row the floor is green', async () => {
    const uitslag = await docsViolations(repo({ gatesTekst: metPaden(nieuwePaden()) }));

    expect(berichten(uitslag).filter((m) => m.includes('floor'))).toEqual([]);
  });

  test('app-padtabel/AC-6: the Edit ask lacks the rule for the app file: mirror report (docs:spiegel:ask:.claude/gates.app.json)', async () => {
    const ask = NIEUW_ALTIJD_VRAGEN.filter((glob) => glob !== GLOB);
    const uitslag = await docsViolations(repo({ gatesTekst: metPaden(nieuwePaden()), ask }));

    expect(uitslag.map((v) => v.key)).toContain(`docs:spiegel:ask:${GLOB}`);
  });
});

describe('app-padtabel/AC-5 without an app file check-docs does not change', () => {
  test('app-padtabel/AC-5: the fixture without an app file has no report at all with .claude/gates.app.json and no docs:gates-app key', async () => {
    const uitslag = await lijst({});

    expect(
      uitslag.filter((v) => v.key.startsWith('docs:gates-app:') || v.message.includes('.claude/gates.app.json: ')),
    ).toEqual([]);
  });
});
