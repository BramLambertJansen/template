// English texts of the kit screens (/design-system), a developer page without a language set; an app overrides them in
// src/web/copy/ui.ts with overrideTexts.
export const designSystemTexts = {
  // Spec design-system: the page title; the example texts are with the catalogue.
  designSystem: { title: 'Design system' },
  // Spec schillen: the shell switch on /design-system ("Shells" tab) and the example navigation in the chosen shell.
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
} as const;
