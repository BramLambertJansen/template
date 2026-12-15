import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { afgeleid } from '../../rails/hooks/lib/padtabel.mjs';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
import { codeownersTekst, eersteGoedkeurder } from '../../scripts/kit/codeowners.mjs';
import {
  NIEUW_ALTIJD_VRAGEN,
  NIEUW_GATES,
  OUDE_GATES_TEKST,
  REPO,
  VLOER,
  nieuw,
  nieuwePaden,
  object,
  repo,
  tekstLijst,
} from './padtabel-kit';

// check-docs on the path table (spec padtabel, How it works 6): coherence rules, duplicate and ! keys, the floor, the
// mirrors to CODEOWNERS and the Edit `ask` on the derived lists, write access against the derived gates, and the old
// shape.
const PREFIX = '.claude/gates.json: paden.';

async function uitslag(gatesTekst: string, extra: { codeowners?: string[]; ask?: string[] } = {}) {
  return docsViolations(repo({ gatesTekst, ...extra }));
}

async function meldingen(paden: Record<string, unknown>, rest: Record<string, unknown> = {}): Promise<string[]> {
  return (await uitslag(JSON.stringify({ ...nieuw(paden), ...rest }))).map((v) => v.message);
}

const padenMeldingen = (lijst: string[]) => lijst.filter((m) => m.startsWith(PREFIX) || m.includes('paden'));

describe('padtabel: the fixture in the new form is clean', () => {
  test('no report at all about paden, mirrors or schrijfrecht (padtabel/AC-3, AC-7, AC-8, AC-10)', async () => {
    const lijst = await uitslag(JSON.stringify(nieuw()));
    expect(padenMeldingen(lijst.map((v) => v.message))).toEqual([]);
    expect(lijst.filter((v) => v.key.startsWith('docs:spiegel:') || v.key.startsWith('docs:schrijfrecht:'))).toEqual(
      [],
    );
  });
});

describe('padtabel/AC-3 coherence between schrijven and besluit', () => {
  test('altijdVragen without besluit-pr is red (padtabel/AC-3)', async () => {
    const paden = { ...nieuwePaden(), 'extra/**': { schrijven: 'altijdVragen', besluit: 'eigenaar' } };
    expect(await meldingen(paden)).toContain(`${PREFIX}extra/**: altijdVragen requires besluit besluit-pr`);
  });

  test.each(['gate', 'voorReview'])('schrijven %s with besluit agent is red (padtabel/AC-3)', async (schrijven) => {
    const paden = { ...nieuwePaden(), 'extra/**': { schrijven, besluit: 'agent' } };
    expect(await meldingen(paden)).toContain(`${PREFIX}extra/**: schrijven ${schrijven} with besluit agent`);
  });
});

describe('padtabel/AC-7 CODEOWNERS and the Edit ask mirror the derived lists', () => {
  // CHANGED (templateregime, ADR 0089 point 3): one report `docs:spiegel:codeowners` for a CODEOWNERS that differs from
  // the derivation, no longer two keys per glob.
  test('CODEOWNERS lacks a derived gate and names one too many: red (padtabel/AC-7)', async () => {
    const codeowners = [...NIEUW_GATES.filter((g) => g !== 'src/core/**'), 'package.json', 'deploy/**'];
    const keys = (await uitslag(JSON.stringify(nieuw()), { codeowners })).map((v) => v.key);
    expect(keys).toContain('docs:spiegel:codeowners');
  });

  // CHANGED (templateregime, ADR 0089 point 3): a CODEOWNERS without package.json differs from the derivation; the key
  // is `docs:spiegel:codeowners`.
  test('CODEOWNERS without the jsonGates key package.json: red (padtabel/AC-7)', async () => {
    const keys = (await uitslag(JSON.stringify(nieuw()), { codeowners: NIEUW_GATES })).map((v) => v.key);
    expect(keys).toContain('docs:spiegel:codeowners');
  });

  test('Edit ask differs from the derived altijdVragen: red (padtabel/AC-7)', async () => {
    const ask = [...NIEUW_ALTIJD_VRAGEN.filter((g) => g !== 'pnpm-lock.yaml'), '.claude/**'];
    const keys = (await uitslag(JSON.stringify(nieuw()), { ask })).map((v) => v.key);
    expect(keys).toContain('docs:spiegel:ask:pnpm-lock.yaml');
    expect(keys).toContain('docs:spiegel:voorreview:.claude/**');
  });

  // CHANGED (templateregime, ADR 0089 point 3): the real CODEOWNERS equals `codeownersTekst` (the decision column of
  // the path table), not gates plus jsonGates; the half about the Edit ask stays the same.
  test('the real CODEOWNERS is the derivation from the path table and the Edit ask exactly the derived altijdVragen (padtabel/AC-7)', () => {
    const ruw = object(JSON.parse(readFileSync(path.join(REPO, '.claude/gates.json'), 'utf8')));
    const lijsten = afgeleid(ruw);
    const eigenaar = eersteGoedkeurder(ruw) ?? '';
    expect(eigenaar).not.toBe('');
    expect(readFileSync(path.join(REPO, '.github/CODEOWNERS'), 'utf8')).toBe(codeownersTekst(ruw, eigenaar));
    const settings = object(JSON.parse(readFileSync(path.join(REPO, '.claude/settings.json'), 'utf8')));
    const ask = tekstLijst(object(settings['permissions'])['ask'])
      .map((regel) => /^Edit\((.+)\)$/.exec(regel)?.[1])
      .filter((pad) => pad !== undefined);
    expect(new Set(ask)).toEqual(new Set(lijsten.altijdVragen));
  });
});

describe('padtabel/AC-8 schrijfrecht of the roles against the derived gates', () => {
  test('docs with docs/** overlaps with gate docs/adr/** (padtabel/AC-8)', async () => {
    const config = nieuw();
    const schrijfrecht = { ...object(config['schrijfrecht']), docs: ['docs/**'] };
    expect(await meldingen(nieuwePaden(), { schrijfrecht })).toContain(
      '.claude/gates.json: schrijfrecht of docs (docs/**) overlaps with gate docs/adr/**',
    );
  });

  test.each(['architect', 'tester', 'reviewer', 'docs'])(
    '%s with src/core/** overlaps with gate src/core/** (padtabel/AC-8)',
    async (rol) => {
      const config = nieuw();
      const schrijfrecht = { ...object(config['schrijfrecht']), [rol]: ['src/core/**'] };
      expect(await meldingen(nieuwePaden(), { schrijfrecht })).toContain(
        `.claude/gates.json: schrijfrecht of ${rol} (src/core/**) overlaps with gate src/core/**`,
      );
    },
  );

  test('a free row (src/**, agent) does not count as a gate (padtabel/AC-8)', async () => {
    const config = nieuw();
    const schrijfrecht = { ...object(config['schrijfrecht']), docs: ['src/web/**'] };
    expect((await meldingen(nieuwePaden(), { schrijfrecht })).filter((m) => m.includes('schrijfrecht'))).toEqual([]);
  });
});

describe('padtabel/AC-9 duplicate keys and ! globs', () => {
  test('the same key twice in the raw text is red (padtabel/AC-9)', async () => {
    const tekst = JSON.stringify(nieuw(), null, 2).replace(
      '"src/**": {',
      '"src/**": {\n      "schrijven": "gate"\n    },\n    "src/**": {',
    );
    expect(tekst.match(/"src\/\*\*":/g)).toHaveLength(2);
    expect((await uitslag(tekst)).map((v) => v.message)).toContain(`${PREFIX}src/**: duplicate key`);
  });

  test('a key !x/** is red (padtabel/AC-9)', async () => {
    const paden = { ...nieuwePaden(), '!x/**': { schrijven: 'gate' } };
    expect(await meldingen(paden)).toContain(`${PREFIX}!x/**: a glob does not start with !`);
  });
});

describe('padtabel/AC-10 the floor', () => {
  test.each(VLOER)('row %s is missing: red (padtabel/AC-10)', async (glob) => {
    const paden = Object.fromEntries(Object.entries(nieuwePaden()).filter(([sleutel]) => sleutel !== glob));
    expect(await meldingen(paden)).toContain(`${PREFIX}${glob}: floor: needs altijdVragen and besluit-pr`);
  });

  test.each(
    VLOER.flatMap((glob) => [
      [glob, 'voorReview', 'besluit-pr'],
      [glob, 'altijdVragen', 'eigenaar'],
    ]),
  )('row %s below the floor (%s, %s): red (padtabel/AC-10)', async (glob = '', schrijven, besluit) => {
    const paden = { ...nieuwePaden(), [glob]: { schrijven, besluit } };
    expect(await meldingen(paden)).toContain(`${PREFIX}${glob}: floor: needs altijdVragen and besluit-pr`);
  });

  test('the floor counts only an own row: .claude/** with altijdVragen does not cover .claude/gates.json (padtabel/AC-10)', async () => {
    const rest = Object.fromEntries(
      Object.entries(nieuwePaden()).filter(([sleutel]) => sleutel !== '.claude/gates.json'),
    );
    const paden = { ...rest, '.claude/**': { schrijven: 'altijdVragen', besluit: 'besluit-pr' } };
    expect(await meldingen(paden)).toContain(`${PREFIX}.claude/gates.json: floor: needs altijdVragen and besluit-pr`);
  });
});

describe('padtabel/AC-11 the old form in check-docs', () => {
  test('gates.json of 30cc352 gives the migration report (padtabel/AC-11)', async () => {
    const ruw = object(JSON.parse(OUDE_GATES_TEKST));
    const codeowners = [...tekstLijst(ruw['gates']), 'package.json'];
    const lijst = (await uitslag(OUDE_GATES_TEKST, { codeowners, ask: tekstLijst(ruw['altijdVragen']) })).map(
      (v) => v.message,
    );
    expect(lijst).toContain('.claude/gates.json: old form without paden; convert the lists to paden (ADR 0079)');
  });

  test('paden next to the old lists is red (padtabel/AC-11)', async () => {
    const lijst = await meldingen(nieuwePaden(), { gates: ['src/core/**'] });
    expect(lijst).toContain('.claude/gates.json: paden next to the old lists');
  });
});
