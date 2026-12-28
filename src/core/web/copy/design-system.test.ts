import { expect, test } from 'vitest';
import { designSystemTexts } from './design-system.ts';

test('kit-app-parts/AC-15: the kit texts of designSystem and schillen are the texts of today', () => {
  expect(designSystemTexts).toStrictEqual({
    designSystem: { title: 'Design system' },
    schillen: {
      schilLabel: 'Shell',
      sidebar: 'Sidebar',
      topbalk: 'Topbar',
      itemsLabel: 'Number of navigation items',
      items3: '3 items',
      items9: '9 items',
      gewoneNavigatie: 'Normal navigation',
      voorbeeld: {
        schillen: 'Shells',
        basis: 'Basics',
        acties: 'Actions',
        formulieren: 'Forms',
        meldingen: 'Notices and status',
        tabellen: 'Tables',
        kaarten: 'Cards',
        layout: 'Navigation and layout',
        patronen: 'Patterns',
      },
    },
  });
});
