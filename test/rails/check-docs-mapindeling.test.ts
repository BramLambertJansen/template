import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
import { lijstUitRegelboek, mapindelingViolations, namenOpSchijf } from '../../scripts/kit/mapindeling.mjs';

// Finding arch10-map-outdated (review 2026-12-01): check-docs rule 24. R-ARCH-10 names per layer under `src/` the
// directories and modules at the first level; the check holds that list against the tracked files in two directions.
const REGELBOEK = 'docs/framework.md';

function regelboek(lagen: string) {
  return `# Framework\n\n- **R-ARCH-10** Mapindeling: \`src/core/\` template met ${lagen}; \`deploy/<host>/\` adapter\n`;
}

const ALLE_LAGEN = [
  '`src/core/api/` route, env',
  '`src/core/web/` ui',
  '`src/core/shared/` can',
  '`src/web/` routes',
  '`src/api/` app, db (gegenereerd)',
  '`src/shared/` ids (vanaf de eerste resource)',
].join('; ');

const BESTANDEN = [
  'src/core/api/route/define.ts',
  'src/core/api/env.ts',
  'src/core/api/env.test.ts',
  'src/core/web/ui/Button.tsx',
  'src/core/shared/can.ts',
  'src/web/routes/index.tsx',
  'src/web/main.tsx',
  'src/api/app.ts',
  'src/api/db/schema.ts',
  'src/shared/ids.ts',
];

function overtredingen(bestanden: readonly string[], tekst = regelboek(ALLE_LAGEN), inTemplate = true) {
  return mapindelingViolations([REGELBOEK, ...bestanden], () => tekst, inTemplate).map((v) => v.key);
}

describe('mapindeling (arch10-map-outdated)', () => {
  test('de lijst per laag komt uit de regel; een toelichting tussen haakjes valt weg', () => {
    const lijst = lijstUitRegelboek(regelboek(ALLE_LAGEN));
    expect([...(lijst?.get('src/api') ?? [])]).toEqual(['app', 'db']);
    expect([...(lijst?.get('src/shared') ?? [])]).toEqual(['ids']);
    expect([...(lijst?.get('src/core/api') ?? [])]).toEqual(['route', 'env']);
  });

  test('mappen tellen altijd, losse .ts-modules alleen in een modulelaag en nooit een test', () => {
    expect([...namenOpSchijf(BESTANDEN, { laag: 'src/core/api', modules: true })].sort()).toEqual(['env', 'route']);
    expect([...namenOpSchijf(BESTANDEN, { laag: 'src/web', modules: false })]).toEqual(['routes']);
  });

  test('lijst en schijf gelijk: groen', () => {
    expect(overtredingen(BESTANDEN)).toEqual([]);
  });

  test('een nieuwe map of module die R-ARCH-10 niet noemt is rood', () => {
    expect(overtredingen([...BESTANDEN, 'src/core/api/jobs/runner.ts', 'src/api/services.ts'])).toEqual([
      'docs:mapindeling:src/core/api:jobs',
      'docs:mapindeling:src/api:services',
    ]);
  });

  test('een naam in R-ARCH-10 die niet bestaat is rood', () => {
    expect(overtredingen(BESTANDEN.filter((file) => file !== 'src/shared/ids.ts'))).toEqual([
      'docs:mapindeling:src/shared:ids',
    ]);
  });

  test('een laag zonder eigen lijst en een ontbrekende regel zijn rood', () => {
    const zonderWeb = ALLE_LAGEN.replace('`src/web/` routes; ', '');
    expect(overtredingen(BESTANDEN, regelboek(zonderWeb))).toEqual(['docs:mapindeling:src/web']);
    expect(overtredingen(BESTANDEN, '# Framework\n')).toEqual(['docs:mapindeling:regel']);
  });

  test('in een app toetst de check niets', () => {
    expect(overtredingen([...BESTANDEN, 'src/api/billing/index.ts'], regelboek(ALLE_LAGEN), false)).toEqual([]);
  });

  test('het regelboek van de template klopt met de repo', async () => {
    expect(readFileSync(REGELBOEK, 'utf8')).toContain('- **R-ARCH-10**');
    const keys = (await docsViolations('.')).map((v) => v.key).filter((key) => key.startsWith('docs:mapindeling'));
    expect(keys).toEqual([]);
  });
});
