// Fixed texts of the core components (AsyncView, RouteError, NotFound, Form, Wizard). The English set is the source of
// the keys: every other set has the same ones (spec ui-language).
export const uiTextsEn = {
  loading: 'Loading…',
  retry: 'Try again',
  notFoundTitle: 'Page not found',
  errorTitle: 'Something went wrong',
  forbiddenTitle: 'No access',
  empty: 'There is nothing to show yet.',
  mainMenu: 'Main menu',
  // Spec schillen: the horizontal navigation in TopbarShell and the menu with the items that do not fit in it.
  mainNavigation: 'Main navigation',
  more: 'More',
  openMenu: 'Open menu',
  // Spec schillen: the name of the app, a link to the start screen (the visible name leads the accessible one, WCAG 2.5.3).
  homeLink: (name: string) => `${name}, to the start screen`,
  // Spec schillen, part C: the button that makes the side menu narrow, and wide again.
  collapseMenu: 'Collapse menu',
  expandMenu: 'Expand menu',
  // WCAG 2.5.3 (label in name): the visible initials are part of the accessible name of the profile button.
  profileMenuLabel: (initials: string) => `Profile menu ${initials}`,
  close: 'Close',
  // The tip of the three dots in a table row (RowActions); their accessible name starts with it.
  rowActions: 'Actions',
  // Empty DataTable and Gallery without their own emptyContent; ListToolbar: clear all filters and the search term.
  noResults: 'No results.',
  clearFilters: 'Clear filters',
  // DataTable as cards on a phone: the select that sorts, and the button that shows the tick boxes.
  sort: 'Sort',
  sortAscending: (column: string) => `${column}, ascending`,
  sortDescending: (column: string) => `${column}, descending`,
  notSorted: 'Not sorted',
  select: 'Select',
  // PagedView: the range under the rows and the page buttons. The numbers arrive formatted; total can be moreThan().
  pageRange: (from: string, to: string, total: string) => `${from} to ${to} of ${total}`,
  moreThan: (count: string) => `more than ${count}`,
  pagesOf: (label: string) => `Pages of ${label}`,
  page: (number: string) => `Page ${number}`,
  pageOf: (page: string, pages: string) => `Page ${page} of ${pages}`,
  previousPage: 'Previous page',
  nextPage: 'Next page',
  // ListToolbar with showActiveFilters: the list of chips, and the button that removes a filter or the search term.
  activeFilters: 'Active filters',
  removeFilter: (name: string) => `Remove ${name}`,
  // AsyncView: loading the next page of an infinite list failed; the loaded rows stay in place.
  loadMoreFailed: 'Could not load more.',
  // AsyncView: a background refresh failed; the content stays.
  refreshFailed: 'Could not refresh.',
  busy: 'Working…',
  cancel: 'Cancel',
  darkTheme: 'Dark theme',
  skipToContent: 'Skip to content',
  // Spec release-versie: the footer of the shell.
  buildInfo: (version: string, build: string | undefined) =>
    build === undefined ? `Version ${version}` : `Version ${version} · build ${build}`,
  visibilityToggle: 'Show password',
  // The file field: its text when empty, and the cross that empties it.
  noFileChosen: 'No file chosen yet',
  removeFile: 'Remove file',
  openCalendar: 'Open calendar',
  // Combobox: the arrow in the field.
  showList: 'Show list',
  breadcrumbs: 'Breadcrumbs',
  copy: 'Copy',
  copied: 'Copied.',
  copyFailed: 'Could not copy. Select and copy the text yourself.',
  wizardNext: 'Next',
  wizardPrevious: 'Previous',
  wizardSubmit: 'Send',
  wizardStepHeading: (step: number, total: number, title: string) =>
    `Step ${String(step)} of ${String(total)}: ${title}`,
  // Spec csv-export: button and notices of ExportCsvButton.
  exportCsv: 'Export CSV',
  exportCsvDone: 'CSV file created.',
  exportCsvFailed: 'Could not export. Try again.',
  // Spec foutreferentie: the requestId with an unexpected server error, for support.
  errorReference: 'Reference:',
  copyErrorReference: 'Copy reference',
  errorReferenceCopied: 'Reference copied.',
  offline: 'You are offline. Changes are not saved until the connection is back.',
  backOnline: 'Back online.',
  // Spec app-thema: the section with component tokens on /design-system.
  componentTokens: 'Component tokens',
  componentTokensIntro:
    'Shape and colour per component; an app overrides them in src/web/styles/theme.css on :root, [data-app-theme].',
  componentTokensTable: 'List of component tokens',
  tokenColumn: 'Token',
  componentColumn: 'Component',
  defaultColumn: 'Default',
  valueColumn: 'Value',
  // Spec app-thema (part C): the theme picker on /design-system.
  appTheme: 'Theme',
  defaultAppTheme: 'Default',
} as const;
