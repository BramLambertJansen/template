// Leerpunt #808: `template:status` (scripts/kit/template-status.mjs) zet een notitie "Bij een update" met het merkteken
// "eerst in een eigen PR" (docs/template-changelog.d/README.md) apart bovenaan onder "Vóór de merge (eigen PR):" en de rest
// onder "Na de merge:". Zonder gemerkte notitie blijft de uitvoer zoals in template-status.test.ts (AC-6). Opzet als daar: een
// fixture-template en -app zonder netwerk; de wijzigingenlijst op template/main krijgt hier eigen notities.
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import {
  CHANGELOG,
  STATUS_SCRIPT,
  TEMPLATE_RELEASES,
  bouwApp,
  bouwTemplate,
  changelogTekst,
  draai,
  git,
  maakSchim,
  ruimOp,
  schrijf,
  tijdelijkeMap,
  toestand,
} from './template-release-kit';
import type { Uitkomst } from './template-release-kit';

afterEach(ruimOp);

/** Een app op `versie` bij een template tot en met 0.4.0, met deze notities per release op template/main. */
function appMetNotities(versie: string, notities: Record<string, string[]>): string {
  const basis = tijdelijkeMap('template-status-vooraf');
  const template = `${basis}/template`;
  mkdirSync(template);
  const shas = bouwTemplate(template, { totEnMet: '0.4.0' });
  const app = bouwApp({ template, shas, root: `${basis}/app`, versie });
  const releases = TEMPLATE_RELEASES.map((release) => ({ ...release, notities: notities[release.versie] ?? [] }));
  schrijf(template, { [CHANGELOG]: changelogTekst(releases.toReversed()) });
  git(template, 'commit', '-q', '-am', 'notities');
  git(app, 'fetch', '-q', '--no-tags', path.resolve(template), 'main:refs/remotes/template/main');
  return app;
}

/** Draait `template:status` met het git-schim en controleert dat het niets ophaalde of schreef. */
function status(root: string): Uitkomst {
  const schim = maakSchim();
  const voor = toestand(root);
  const uit = draai(STATUS_SCRIPT, [], { cwd: root, env: schim.env });
  expect(toestand(root)).toStrictEqual(voor);
  expect(schim.netwerkPogingen()).toStrictEqual([]);
  return uit;
}

const regels = (uit: Uitkomst): string[] => uit.uit.trimEnd().split('\n');
const VOORAF = 'Voeg eerst in een eigen PR SLEUTEL-0.3.0 toe aan .claude/gates.json.';

describe('leerpunt #808: template:status zet een notitie "eerst in een eigen PR" vóór de merge', () => {
  test('leerpunt #808: de gemerkte notitie staat bovenaan onder "Vóór de merge (eigen PR):", de rest onder "Na de merge:"', () => {
    const app = appMetNotities('0.2.0', {
      '0.2.0': ['OUDE-NOTITIE van 0.2.0.'],
      '0.3.0': ['Voer NOTITIE-0.3.0 uit.', VOORAF],
    });

    const uit = status(app);

    expect(uit.status, uit.uit).toBe(0);
    expect(regels(uit).slice(2)).toStrictEqual([
      'Openstaande releases: 0.3.0, 0.4.0',
      '',
      'Vóór de merge (eigen PR):',
      'Bij een update naar 0.3.0:',
      `- ${VOORAF}`,
      '',
      'Na de merge:',
      'Bij een update naar 0.3.0:',
      '- Voer NOTITIE-0.3.0 uit.',
      'Bij een update naar 0.4.0: geen notities.',
    ]);
  });

  test('leerpunt #808: het merkteken telt ook met hoofdletter en over een omgebroken regel; na de merge blijft "geen notities"', () => {
    const app = appMetNotities('0.2.0', { '0.4.0': ['Eerst in een eigen\n  PR: zet SLEUTEL-0.4.0.'] });

    const uit = status(app);

    expect(uit.status, uit.uit).toBe(0);
    expect(regels(uit).slice(2)).toStrictEqual([
      'Openstaande releases: 0.3.0, 0.4.0',
      '',
      'Vóór de merge (eigen PR):',
      'Bij een update naar 0.4.0:',
      '- Eerst in een eigen PR: zet SLEUTEL-0.4.0.',
      '',
      'Na de merge:',
      'Bij een update naar 0.3.0: geen notities.',
      'Bij een update naar 0.4.0: geen notities.',
    ]);
  });

  test('leerpunt #808: zonder gemerkte notitie blijft de uitvoer één lijst zonder de koppen', () => {
    const app = appMetNotities('0.2.0', { '0.3.0': ['Voer NOTITIE-0.3.0 uit.'] });

    const uit = status(app);

    expect(uit.status, uit.uit).toBe(0);
    expect(regels(uit).slice(2)).toStrictEqual([
      'Openstaande releases: 0.3.0, 0.4.0',
      '',
      'Bij een update naar 0.3.0:',
      '- Voer NOTITIE-0.3.0 uit.',
      'Bij een update naar 0.4.0: geen notities.',
    ]);
  });
});
