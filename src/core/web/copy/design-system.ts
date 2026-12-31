// English texts of the kit screens (/design-system), a developer page without a language set; an app overrides them in
// src/web/copy/ui.ts with overrideTexts.
export const designSystemTexts = {
  // Spec design-system: the page title; the example texts are with the catalogue.
  designSystem: { title: 'Design system' },
  // Spec schillen: the shell switch on /design-system ("Shells" tab) and the example navigation in the chosen shell.
  shells: {
    shellLabel: 'Shell',
    sidebar: 'Sidebar',
    topbalk: 'Topbar',
    itemsLabel: 'Number of navigation items',
    items3: '3 items',
    items9: '9 items',
    normalNavigation: 'Normal navigation',
    example: {
      shells: 'Shells',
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

// Spec trial-screen: the texts of the example work screen (/design-system/example) and of the examples of its parts.
// Sample data like the rest of the catalogue, so an app does not override them.
export const trialScreenTexts = {
  link: 'Open the example screen',
  title: 'Tonight',
  revenue: 'Revenue tonight',
  revenueTrend: {
    up: (percent: string) => `${percent}% more than yesterday`,
    down: (percent: string) => `${percent}% less than yesterday`,
    flat: () => 'The same as yesterday',
  },
  products: 'Products',
  kindsLabel: 'Kind of product',
  kinds: { all: 'All', beer: 'Beer', soft: 'Soft drinks', wine: 'Wine', other: 'Other' },
  productNames: {
    lager: 'Lager',
    wheat: 'Wheat beer',
    radler: 'Radler 0.0',
    cola: 'Cola',
    orange: 'Orange soda',
    wine: 'White wine',
    coffee: 'Coffee',
    toastie: 'Ham and cheese toastie',
  },
  units: { keg: 'keg 50 l', bottle: 'bottle', glass: 'glass', cup: 'cup', piece: 'piece' },
  left: (unit: string, count: string) => `${unit}, ${count} left`,
  nothingLeft: (unit: string) => `${unit}, nothing left`,
  out: 'Out',
  chosen: (count: string) => `${count} chosen`,
  oneLess: (product: string) => `One less ${product}`,
  selected: (count: number, total: string) => `${String(count)} ${count === 1 ? 'product' : 'products'} · ${total}`,
  barLabel: 'Actions for this order',
  clear: 'Clear',
  chooseMember: 'Choose member',
  memberTitle: 'Who is this for?',
  ordered: (member: string) => `Ordered for ${member}`,
  orders: 'Orders',
  tonight: 'Tonight',
  yesterday: 'Yesterday',
  almostEmpty: 'Almost empty',
  share: (value: string, max: string) => `${value} of ${max}`,
  latest: 'Latest orders',
  line: (count: number, product: string) => `${String(count)} × ${product}`,
  justNow: 'just now',
  undo: 'Undo',
  undoName: (order: number, member: string) => `Undo order ${String(order)} of ${member}`,
  undone: (member: string) => `Order of ${member} undone`,
  noOrders: 'No orders left.',
} as const;
