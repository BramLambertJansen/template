import { appExamples } from '../app-examples/examples.tsx';
import type { VakId } from './vakken.ts';

// One place per existing kit part, with the tab where it is; the source index keeps determining the inventory.
export interface ExampleTarget {
  readonly names: readonly string[];
  readonly id: string;
  readonly vak: VakId;
  readonly text: string;
}

const groups: readonly ExampleTarget[] = [
  {
    names: ['PasswordInput', 'DateInput'],
    id: 'example-input-utilities',
    vak: 'formulieren',
    text: 'Show and hide a password, fill in a native date field and try validation and reset.',
  },
  {
    names: ['Breadcrumbs'],
    id: 'example-breadcrumbs',
    vak: 'layout',
    text: 'Navigate to a parent page; the current page is text.',
  },
  {
    names: ['CopyButton'],
    id: 'example-copy-button',
    vak: 'acties',
    text: 'Copy the visible example address to the clipboard.',
  },
  {
    names: ['FormErrorSummary', 'FormChanges', 'UnsavedChangesGuard', 'EditableSection'],
    id: 'example-editable-details',
    vak: 'patronen',
    text: 'Edit contact details, send invalid input, clear changes or try to leave the page.',
  },
  {
    names: ['Wizard'],
    id: 'example-wizard',
    vak: 'patronen',
    text: 'Fill in three steps; Previous keeps your input. This example stores nothing outside the browser.',
  },
  {
    names: ['BulkActions'],
    id: 'example-bulk-actions',
    vak: 'patronen',
    text: 'Select rows, process them and choose Finish; failed rows stay selected.',
  },
  {
    names: ['DataTable', 'DataTableHeading', 'ExportCsvButton'],
    id: 'example-data-table',
    vak: 'gegevens',
    text: 'Search, filter, sort, select and load local rows; export the rows shown as CSV.',
  },
  {
    names: ['DownloadJsonButton'],
    id: 'example-download-json-button',
    vak: 'gegevens',
    text: 'Fetch data only on a click and download it as a JSON file.',
  },
  {
    names: ['Tabs'],
    id: 'example-tabs',
    vak: 'gegevens',
    text: 'Arrow keys move the focus; Enter activates. Input is kept.',
  },
  {
    names: ['Gallery', 'GalleryImage'],
    id: 'example-gallery',
    vak: 'gegevens',
    text: 'Open the preview and look at empty and missing images.',
  },
  {
    names: ['Avatar'],
    id: 'example-avatar',
    vak: 'gegevens',
    text: 'Initials in three sizes, a photo and a failed photo.',
  },
  {
    names: ['Image'],
    id: 'example-image',
    vak: 'gegevens',
    text: 'Three aspect ratios, a missing and a decorative image.',
  },
  {
    names: ['StatTile'],
    id: 'example-stat-tile',
    vak: 'gegevens',
    text: 'Four KPI tiles with trend, explanation and link; narrow the window for one column.',
  },
  {
    names: ['Combobox', 'ComboboxPopup'],
    id: 'example-combobox',
    vak: 'formulieren',
    text: 'Search and choose an option; also look at disabled, invalid and the dialog.',
  },
  {
    names: ['FormComboboxField'],
    id: 'example-form-combobox',
    vak: 'formulieren',
    text: 'Real form binding with validation, server field error and reset.',
  },
  {
    names: ['Accordion', 'AccordionItem'],
    id: 'example-accordion',
    vak: 'gegevens',
    text: 'Open and close single or multiple; the second instance is controlled by the parent.',
  },
  {
    names: ['List', 'ListItem'],
    id: 'example-list',
    vak: 'gegevens',
    text: 'List with separate actions, long content and an empty list.',
  },
  {
    names: ['DescriptionList'],
    id: 'example-description-list',
    vak: 'gegevens',
    text: 'Terms and values, long content and an empty metadata overview.',
  },
  { names: ['Button'], id: 'example-button', vak: 'acties', text: 'Button variants; busy is below.' },
  {
    names: ['TextLink'],
    id: 'example-text-link',
    vak: 'acties',
    text: 'Follow a link to another page; the focus ring appears with Tab.',
  },
  {
    names: ['Dialog'],
    id: 'example-dialog',
    vak: 'acties',
    text: 'Open the dialog. The mobile sheet is in the main menu.',
  },
  {
    names: ['DropdownMenu'],
    id: 'example-dropdown',
    vak: 'acties',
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
    vak: 'layout',
    text: 'Look at the real navigation and topbar around this page; open the main menu on mobile. Turn off the network (developer tools, Offline) for the offline notice, or print for the print view.',
  },
  {
    names: ['SidebarShell', 'TopbarShell', 'TopbarNav', 'ShellFrame', 'MenuButton', 'MenuSheet'],
    id: 'example-schillen',
    vak: 'schillen',
    text: 'Choose Sidebar or Topbar and 3 or 9 items: the whole page switches shell. Normal navigation switches it back.',
  },
  {
    names: ['ToastProvider', 'ToastCard', 'Toaster'],
    id: 'example-toast',
    vak: 'meldingen',
    text: 'Show a toast. The provider and the internal ToastCard work through this composition.',
  },
  {
    names: ['ErrorTextsProvider', 'RouteError', 'NotFound'],
    id: 'example-errors',
    vak: 'meldingen',
    text: 'The error preview uses the global error texts provider.',
  },
  {
    names: ['RefreshError'],
    id: 'example-refresh-error',
    vak: 'patronen',
    text: 'Choose Refresh and let it fail: the content stays, with a notice above it.',
  },
  {
    names: ['NextPageError'],
    id: 'example-next-page',
    vak: 'patronen',
    text: 'Choose Load more: the first time it fails, the rows stay and Try again fetches the rest.',
  },
  {
    names: ['ErrorReference'],
    id: 'example-error-reference',
    vak: 'meldingen',
    text: 'Copy the reference of the fictional server error.',
  },
  {
    names: ['AsyncView', 'RefreshStatus'],
    id: 'example-async',
    vak: 'meldingen',
    text: 'Choose loading, error, empty or result; after an error Try again works.',
  },
  {
    names: ['Card', 'CardHeader', 'CardTitle', 'CardDescription', 'CardContent', 'CardFooter'],
    id: 'example-card',
    vak: 'gegevens',
    text: 'The components together form this card.',
  },
  {
    names: ['PageTitle', 'PageHeader'],
    id: 'example-header',
    vak: 'layout',
    text: 'Page header with title and action.',
  },
  { names: ['Notice'], id: 'example-notice', vak: 'meldingen', text: 'Every notice tone below each other.' },
  {
    names: ['CenteredCard'],
    id: 'example-centered',
    vak: 'layout',
    text: 'Preview without an extra main or page title.',
  },
  {
    names: ['Checkbox', 'RadioGroup', 'Textarea'],
    id: 'example-controls',
    vak: 'formulieren',
    text: 'Interactive form; disabled and invalid follow below.',
  },
  {
    names: ['ConfirmDialog', 'ConfirmError'],
    id: 'example-confirm',
    vak: 'acties',
    text: 'Open the confirmation and confirm to see busy; the failing variant shows the error in the dialog.',
  },
  {
    names: ['EmptyState'],
    id: 'example-empty',
    vak: 'meldingen',
    text: 'Empty content with and without description and action.',
  },
  {
    names: ['Field', 'Form', 'FormField', 'Input', 'Select', 'FormCheckboxField', 'FormRadioGroupField'],
    id: 'example-form-states',
    vak: 'formulieren',
    text: 'Validation, disabled fields, server errors, field errors and a controllable pending submit.',
  },
  {
    names: ['ListToolbar'],
    id: 'example-toolbar',
    vak: 'patronen',
    text: 'Search, filter or sort; then Clear filters appears.',
  },
  { names: ['QrCode'], id: 'example-qr', vak: 'gegevens', text: 'QR code with sample data.' },
  {
    names: ['RelativeTime'],
    id: 'example-relative-time',
    vak: 'gegevens',
    text: 'Look at moments in the past and the future; the full date is in the tooltip.',
  },
  {
    names: ['Table', 'TableHeader', 'TableBody', 'TableRow', 'TableHead', 'TableCell'],
    id: 'example-table',
    vak: 'gegevens',
    text: 'All table components in one example.',
  },
  { names: ['StatusBadge'], id: 'example-badges', vak: 'meldingen', text: 'All five tone variants side by side.' },
  {
    names: ['Text', 'Heading', 'Stack', 'Inline'],
    id: 'example-typografie',
    vak: 'layout',
    text: 'Typography and spacing from components: text size, tone and weight, headings per level and vertical or horizontal stacks.',
  },
  {
    names: ['TokenSwatch', 'TypeSample'],
    id: 'example-tokens',
    vak: 'basis',
    text: 'Every colour, text size, weight and the monospace font; density, layers and motion as class and token.',
  },
  { names: ['Section'], id: 'example-layout', vak: 'layout', text: 'The named example blocks use Section.' },
  {
    names: ['ThemeScope'],
    id: 'example-componenttokens',
    vak: 'basis',
    text: 'Choose a theme above the tabs: all examples are then in a ThemeScope with that theme.',
  },
];

// The kit groups go first, then the examples of the app.
export function exampleTarget(name: string): ExampleTarget | undefined {
  const kit = groups.find((group) => group.names.includes(name));
  if (kit !== undefined) return kit;
  const own = appExamples.find((example) => example.names.includes(name));
  return own === undefined ? undefined : { names: own.names, id: own.id, vak: 'eigen', text: own.text };
}

export function showExample(id: string) {
  const target = document.getElementById(id);
  target?.focus();
  target?.scrollIntoView({ block: 'start' });
}
