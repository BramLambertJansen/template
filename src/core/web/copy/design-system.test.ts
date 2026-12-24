import { expect, test } from 'vitest';
import { designSystemTexts } from './design-system.ts';

test('kit-app-parts/AC-15: the kit texts of designSystem and schillen are the texts of today', () => {
  expect(designSystemTexts).toStrictEqual({
    designSystem: { title: 'Design system' },
    schillen: {
      schilLabel: 'Schil',
      sidebar: 'Sidebar',
      topbalk: 'Topbalk',
      itemsLabel: 'Aantal navigatie-items',
      items3: '3 items',
      items9: '9 items',
      gewoneNavigatie: 'Gewone navigatie',
      voorbeeld: {
        schillen: 'Schillen',
        basis: 'Basis',
        acties: 'Acties',
        formulieren: 'Formulieren',
        meldingen: 'Meldingen en status',
        tabellen: 'Tabellen',
        kaarten: 'Kaarten',
        layout: 'Navigatie en layout',
        patronen: 'Patronen',
      },
    },
  });
});
