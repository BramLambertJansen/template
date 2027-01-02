import { appExamples } from '../app-examples/examples.tsx';
import type { SectionId } from './sections.ts';

// One place per existing kit part, with the tab where it is; the source index keeps determining the inventory.
export interface ExampleTarget {
  readonly names: readonly string[];
  readonly id: string;
  readonly section: SectionId;
  readonly text: string;
}

const groups: readonly ExampleTarget[] = [
  {
    names: ['PasswordInput', 'DateInput', 'FileInput'],
    id: 'example-input-utilities',
    section: 'formulieren',
    text: 'Show and hide a password, fill in a native date field and try validation and reset.',
  },
  {
    names: ['Breadcrumbs'],
    id: 'example-breadcrumbs',
    section: 'layout',
    text: 'Navigate to a parent page; the current page is text.',
  },
  {
    names: ['CopyButton'],
    id: 'example-copy-button',
    section: 'acties',
    text: 'Copy the visible example address to the clipboard.',
  },
  {
    names: ['FormErrorSummary', 'FormChanges', 'UnsavedChangesGuard', 'EditableSection'],
    id: 'example-editable-details',
    section: 'patronen',
    text: 'Edit contact details, send invalid input, clear changes or try to leave the page.',
  },
  {
    names: ['Wizard'],
    id: 'example-wizard',
    section: 'patronen',
    text: 'Fill in three steps; Previous keeps your input. This example stores nothing outside the browser.',
  },
  {
    names: ['BulkActions'],
    id: 'example-bulk-actions',
    section: 'patronen',
    text: 'Select rows, process them and choose Finish; failed rows stay selected.',
  },
  {
    names: ['DataTable', 'DataTableHeading', 'ExportCsvButton'],
    id: 'example-data-table',
    section: 'gegevens',
    text: 'Search, filter, sort, select and load local rows; export the rows shown as CSV.',
  },
  {
    names: ['PagedView', 'PageLink', 'PageLinks', 'CorrectedAddress', 'AddressCorrection'],
    id: 'example-paged-view',
    section: 'gegevens',
    text: 'Page through local rows as a table or as blocks.',
  },
  {
    names: ['DownloadJsonButton'],
    id: 'example-download-json-button',
    section: 'gegevens',
    text: 'Fetch data only on a click and download it as a JSON file.',
  },
  {
    names: ['Tabs'],
    id: 'example-tabs',
    section: 'gegevens',
    text: 'Arrow keys move the focus; Enter activates. Input is kept.',
  },
  {
    names: ['RowActions'],
    id: 'example-row-actions',
    section: 'gegevens',
    text: 'Icons and three dots, with a switch for a busy row.',
  },
  {
    names: ['Gallery', 'GalleryImage'],
    id: 'example-gallery',
    section: 'gegevens',
    text: 'Open the preview and look at empty and missing images.',
  },
  {
    names: ['Avatar'],
    id: 'example-avatar',
    section: 'gegevens',
    text: 'Initials in three sizes, a photo and a failed photo.',
  },
  {
    names: ['Image'],
    id: 'example-image',
    section: 'gegevens',
    text: 'Three aspect ratios, a missing and a decorative image.',
  },
  {
    names: ['StatTile'],
    id: 'example-stat-tile',
    section: 'gegevens',
    text: 'Four KPI tiles with trend, explanation and link, and the heavy one below; narrow the window for one column.',
  },
  {
    names: ['ActionRow'],
    id: 'example-action-row',
    section: 'gegevens',
    text: 'A row that counts each press, and one that cannot be pressed.',
  },
  {
    names: ['Meter'],
    id: 'example-meter',
    section: 'gegevens',
    text: 'A share of a maximum, in the color of each kind.',
  },
  {
    names: ['Combobox', 'ComboboxButtons', 'ComboboxPopup'],
    id: 'example-combobox',
    section: 'formulieren',
    text: 'Search and choose an option; also look at disabled, invalid and the dialog.',
  },
  {
    names: ['FormComboboxField'],
    id: 'example-form-combobox',
    section: 'formulieren',
    text: 'Real form binding with validation, server field error and reset.',
  },
  {
    names: ['Accordion', 'AccordionItem'],
    id: 'example-accordion',
    section: 'gegevens',
    text: 'Open and close single or multiple; the second instance is controlled by the parent.',
  },
  {
    names: ['List', 'ListItem'],
    id: 'example-list',
    section: 'gegevens',
    text: 'List with separate actions, long content and an empty list.',
  },
  {
    names: ['DescriptionList'],
    id: 'example-description-list',
    section: 'gegevens',
    text: 'Terms and values, long content and an empty metadata overview.',
  },
  { names: ['Button'], id: 'example-button', section: 'acties', text: 'Button variants; busy is below.' },
  {
    names: ['TextLink'],
    id: 'example-text-link',
    section: 'acties',
    text: 'Follow a link to another page; the focus ring appears with Tab.',
  },
  {
    names: ['Dialog'],
    id: 'example-dialog',
    section: 'acties',
    text: 'Open the dialog. The sheets open with Open menu and, on a phone with more than four items, with More in the main menu.',
  },
  {
    names: ['DropdownMenu'],
    id: 'example-dropdown',
    section: 'acties',
    text: 'Open the menu; busy items are in the separate busy example.',
  },
  {
    names: [
      'NavLink',
      'Sidebar',
      'Topbar',
      'AppShell',
      'ThemeToggle',
      'OfflineNotice',
      'ShellSessionProvider',
      'UiLanguageProvider',
    ],
    id: 'example-layout',
    section: 'layout',
    text: 'Look at the real navigation and topbar around this page; open the main menu on mobile. Turn off the network (developer tools, Offline) for the offline notice, or print for the print view.',
  },
  {
    names: [
      'SidebarShell',
      'TopbarShell',
      'TopbarNav',
      'BottomMenu',
      'ShellFrame',
      'MenuButton',
      'MenuSheet',
      'AppName',
    ],
    id: 'example-schillen',
    section: 'schillen',
    text: 'Choose Sidebar or Topbar and 3 or 9 items: the whole page switches shell. Normal navigation switches it back.',
  },
  {
    names: ['ToastProvider', 'ToastCard', 'Toaster'],
    id: 'example-toast',
    section: 'meldingen',
    text: 'Show a toast. The provider and the internal ToastCard work through this composition.',
  },
  {
    names: ['ErrorTextsProvider', 'RouteError', 'NotFound'],
    id: 'example-errors',
    section: 'meldingen',
    text: 'The error preview uses the global error texts provider.',
  },
  {
    names: ['RefreshError'],
    id: 'example-refresh-error',
    section: 'patronen',
    text: 'Choose Refresh and let it fail: the content stays, with a notice above it.',
  },
  {
    names: ['NextPageError'],
    id: 'example-next-page',
    section: 'patronen',
    text: 'Choose Load more: the first time it fails, the rows stay and Try again fetches the rest.',
  },
  {
    names: ['ErrorReference'],
    id: 'example-error-reference',
    section: 'meldingen',
    text: 'Copy the reference of the fictional server error.',
  },
  {
    names: ['AsyncView', 'RefreshStatus'],
    id: 'example-async',
    section: 'meldingen',
    text: 'Choose loading, error, empty or result; after an error Try again works.',
  },
  {
    names: ['Skeleton'],
    id: 'example-skeleton',
    section: 'meldingen',
    text: 'Shapes; slow load.',
  },
  {
    names: ['Card', 'CardHeader', 'CardTitle', 'CardDescription', 'CardContent', 'CardFooter'],
    id: 'example-card',
    section: 'gegevens',
    text: 'The components together form this card.',
  },
  {
    names: ['PageTitle', 'PageHeader'],
    id: 'example-header',
    section: 'layout',
    text: 'Page header with title and action.',
  },
  { names: ['Notice'], id: 'example-notice', section: 'meldingen', text: 'Every notice tone below each other.' },
  {
    names: ['CenteredCard'],
    id: 'example-centered',
    section: 'layout',
    text: 'Preview without an extra main or page title.',
  },
  {
    names: ['Checkbox', 'RadioGroup', 'Textarea'],
    id: 'example-controls',
    section: 'formulieren',
    text: 'Interactive form; disabled and invalid follow below.',
  },
  {
    names: ['ConfirmDialog', 'ConfirmError'],
    id: 'example-confirm',
    section: 'acties',
    text: 'Open the confirmation and confirm to see busy; the failing variant shows the error in the dialog.',
  },
  {
    names: ['EmptyState'],
    id: 'example-empty',
    section: 'meldingen',
    text: 'Empty content with and without description and action.',
  },
  {
    names: ['Field', 'Form', 'FormField', 'Input', 'Select', 'FormCheckboxField', 'FormRadioGroupField'],
    id: 'example-form-states',
    section: 'formulieren',
    text: 'Validation, disabled fields, server errors, field errors and a controllable pending submit.',
  },
  {
    names: ['ListToolbar'],
    id: 'example-toolbar',
    section: 'patronen',
    text: 'Search, filter or sort; then Clear filters appears.',
  },
  { names: ['QrCode'], id: 'example-qr', section: 'gegevens', text: 'QR code with sample data.' },
  {
    names: ['RelativeTime'],
    id: 'example-relative-time',
    section: 'gegevens',
    text: 'Look at moments in the past and the future; the full date is in the tooltip.',
  },
  {
    names: ['Table', 'TableHeader', 'TableBody', 'TableRow', 'TableHead', 'TableCell'],
    id: 'example-table',
    section: 'gegevens',
    text: 'All table components in one example.',
  },
  { names: ['StatusBadge'], id: 'example-badges', section: 'meldingen', text: 'All five tone variants side by side.' },
  {
    names: ['Text', 'Heading', 'Stack', 'Inline'],
    id: 'example-typografie',
    section: 'layout',
    text: 'Typography and spacing from components: text size, tone and weight, headings per level and vertical or horizontal stacks.',
  },
  {
    names: ['TokenSwatch', 'TypeSample'],
    id: 'example-tokens',
    section: 'basis',
    text: 'Every colour, text size, weight and the monospace font; density, layers and motion as class and token.',
  },
  { names: ['Section'], id: 'example-layout', section: 'layout', text: 'The named example blocks use Section.' },
  {
    names: ['ThemeScope'],
    id: 'example-componenttokens',
    section: 'basis',
    text: 'Choose a theme above the tabs: all examples are then in a ThemeScope with that theme.',
  },
];

// The kit groups go first, then the examples of the app.
export function exampleTarget(name: string): ExampleTarget | undefined {
  const kit = groups.find((group) => group.names.includes(name));
  if (kit !== undefined) return kit;
  const own = appExamples.find((example) => example.names.includes(name));
  return own === undefined ? undefined : { names: own.names, id: own.id, section: 'eigen', text: own.text };
}

export function showExample(id: string) {
  const target = document.getElementById(id);
  target?.focus();
  target?.scrollIntoView({ block: 'start' });
}
