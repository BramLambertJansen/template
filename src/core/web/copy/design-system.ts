// Dutch texts of the kit screens (/design-system); an app overrides them in src/web/copy/ui.ts with overrideTexts.
export const designSystemTexts = {
  // Spec design-system: the page title; the example texts are with the catalogue.
  designSystem: { title: 'Design system' },
  // Spec schillen: the shell switch on /design-system ("Schillen" tab) and the example navigation in the chosen shell.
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
} as const;
