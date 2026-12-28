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
    text: 'Toon en verberg een wachtwoord, vul een native datumveld in en probeer validatie en reset.',
  },
  {
    names: ['Breadcrumbs'],
    id: 'example-breadcrumbs',
    vak: 'layout',
    text: 'Navigeer naar een bovenliggende pagina; de huidige pagina is tekst.',
  },
  {
    names: ['CopyButton'],
    id: 'example-copy-button',
    vak: 'acties',
    text: 'Kopieer het zichtbare voorbeeldadres naar het klembord.',
  },
  {
    names: ['FormErrorSummary', 'FormChanges', 'UnsavedChangesGuard', 'EditableSection'],
    id: 'example-editable-details',
    vak: 'patronen',
    text: 'Bewerk contactgegevens, verstuur ongeldige invoer, wis wijzigingen of probeer de pagina te verlaten.',
  },
  {
    names: ['Wizard'],
    id: 'example-wizard',
    vak: 'patronen',
    text: 'Vul drie stappen in; Vorige bewaart je invoer. Dit voorbeeld bewaart niets buiten de browser.',
  },
  {
    names: ['BulkActions'],
    id: 'example-bulk-actions',
    vak: 'patronen',
    text: 'Selecteer rijen, verwerk ze en kies Afronden; mislukte rijen blijven geselecteerd.',
  },
  {
    names: ['DataTable', 'DataTableHeading', 'ExportCsvButton'],
    id: 'example-data-table',
    vak: 'gegevens',
    text: 'Zoek, filter, sorteer, selecteer en laad lokale rijen; exporteer de getoonde rijen als CSV.',
  },
  {
    names: ['DownloadJsonButton'],
    id: 'example-download-json-button',
    vak: 'gegevens',
    text: 'Haal gegevens pas bij een klik op en download ze als JSON-bestand.',
  },
  {
    names: ['Tabs'],
    id: 'example-tabs',
    vak: 'gegevens',
    text: 'Pijltjes verplaatsen focus; Enter activeert. Invoer blijft bewaard.',
  },
  {
    names: ['Gallery', 'GalleryImage'],
    id: 'example-gallery',
    vak: 'gegevens',
    text: 'Open de preview en bekijk lege en ontbrekende afbeeldingen.',
  },
  {
    names: ['Avatar'],
    id: 'example-avatar',
    vak: 'gegevens',
    text: 'Initialen in drie maten, een foto en een mislukte foto.',
  },
  {
    names: ['Image'],
    id: 'example-image',
    vak: 'gegevens',
    text: 'Drie beeldverhoudingen, een ontbrekende en een decoratieve afbeelding.',
  },
  {
    names: ['StatTile'],
    id: 'example-stat-tile',
    vak: 'gegevens',
    text: 'Vier KPI-tegels met trend, toelichting en link; versmal het venster voor één kolom.',
  },
  {
    names: ['Combobox', 'ComboboxPopup'],
    id: 'example-combobox',
    vak: 'formulieren',
    text: 'Zoek en kies een optie; bekijk ook disabled, invalid en de dialoog.',
  },
  {
    names: ['FormComboboxField'],
    id: 'example-form-combobox',
    vak: 'formulieren',
    text: 'Echte formulierbinding met validatie, serverveldfout en reset.',
  },
  {
    names: ['Accordion', 'AccordionItem'],
    id: 'example-accordion',
    vak: 'gegevens',
    text: 'Open en sluit single of multiple; de tweede instantie wordt door de ouder beheerd.',
  },
  {
    names: ['List', 'ListItem'],
    id: 'example-list',
    vak: 'gegevens',
    text: 'Lijst met zelfstandige acties, lange inhoud en een lege lijst.',
  },
  {
    names: ['DescriptionList'],
    id: 'example-description-list',
    vak: 'gegevens',
    text: 'Termen en waarden, lange inhoud en een leeg metadataoverzicht.',
  },
  { names: ['Button'], id: 'example-button', vak: 'acties', text: 'Knopvarianten; busy staat eronder.' },
  {
    names: ['TextLink'],
    id: 'example-text-link',
    vak: 'acties',
    text: 'Volg een link naar een andere pagina; de focusring verschijnt met Tab.',
  },
  {
    names: ['Dialog'],
    id: 'example-dialog',
    vak: 'acties',
    text: 'Open de dialoog. De mobiele sheet zit in het hoofdmenu.',
  },
  {
    names: ['DropdownMenu'],
    id: 'example-dropdown',
    vak: 'acties',
    text: 'Open het menu; busy-items staan in het aparte busy-voorbeeld.',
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
    text: 'Bekijk de echte navigatie en topbalk rondom deze pagina; open op mobiel het hoofdmenu. Zet het netwerk uit (ontwikkelhulpmiddelen, Offline) voor de offlinemelding, of druk af voor de printweergave.',
  },
  {
    names: ['SidebarShell', 'TopbarShell', 'TopbarNav', 'ShellFrame', 'MenuButton', 'MenuSheet'],
    id: 'example-schillen',
    vak: 'schillen',
    text: 'Kies Sidebar of Topbalk en 3 of 9 items: de hele pagina wisselt van schil. Gewone navigatie zet hem terug.',
  },
  {
    names: ['ToastProvider', 'ToastCard', 'Toaster'],
    id: 'example-toast',
    vak: 'meldingen',
    text: 'Toon een toast. Provider en interne ToastCard werken via deze compositie.',
  },
  {
    names: ['ErrorTextsProvider', 'RouteError', 'NotFound'],
    id: 'example-errors',
    vak: 'meldingen',
    text: 'De foutpreview gebruikt de globale fouttekstenprovider.',
  },
  {
    names: ['RefreshError'],
    id: 'example-refresh-error',
    vak: 'patronen',
    text: 'Kies Verversen en laat het mislukken: de inhoud blijft staan, met een melding erboven.',
  },
  {
    names: ['NextPageError'],
    id: 'example-next-page',
    vak: 'patronen',
    text: 'Kies Meer laden: de eerste keer faalt het, de rijen blijven staan en Opnieuw proberen haalt de rest.',
  },
  {
    names: ['ErrorReference'],
    id: 'example-error-reference',
    vak: 'meldingen',
    text: 'Kopieer de referentie van de fictieve serverfout.',
  },
  {
    names: ['AsyncView', 'RefreshStatus'],
    id: 'example-async',
    vak: 'meldingen',
    text: 'Kies laden, fout, leeg of resultaat; na een fout werkt Opnieuw proberen.',
  },
  {
    names: ['Card', 'CardHeader', 'CardTitle', 'CardDescription', 'CardContent', 'CardFooter'],
    id: 'example-card',
    vak: 'gegevens',
    text: 'De onderdelen vormen samen deze kaart.',
  },
  {
    names: ['PageTitle', 'PageHeader'],
    id: 'example-header',
    vak: 'layout',
    text: 'Paginakop met titel en actie.',
  },
  { names: ['Notice'], id: 'example-notice', vak: 'meldingen', text: 'Elke meldingstoon onder elkaar.' },
  { names: ['CenteredCard'], id: 'example-centered', vak: 'layout', text: 'Preview zonder extra main of paginatitel.' },
  {
    names: ['Checkbox', 'RadioGroup', 'Textarea'],
    id: 'example-controls',
    vak: 'formulieren',
    text: 'Interactief formulier; disabled en invalid volgen eronder.',
  },
  {
    names: ['ConfirmDialog', 'ConfirmError'],
    id: 'example-confirm',
    vak: 'acties',
    text: 'Open de bevestiging en bevestig om busy te bekijken; de mislukte variant toont de fout in de dialoog.',
  },
  {
    names: ['EmptyState'],
    id: 'example-empty',
    vak: 'meldingen',
    text: 'Lege inhoud met en zonder beschrijving en actie.',
  },
  {
    names: ['Field', 'Form', 'FormField', 'Input', 'Select', 'FormCheckboxField', 'FormRadioGroupField'],
    id: 'example-form-states',
    vak: 'formulieren',
    text: 'Validatie, disabled velden, serverfouten, veldfouten en bestuurbare pending-submit.',
  },
  {
    names: ['ListToolbar'],
    id: 'example-toolbar',
    vak: 'patronen',
    text: 'Zoek, filter of sorteer; daarna verschijnt Filters wissen.',
  },
  { names: ['QrCode'], id: 'example-qr', vak: 'gegevens', text: 'QR-code met voorbeelddata.' },
  {
    names: ['RelativeTime'],
    id: 'example-relative-time',
    vak: 'gegevens',
    text: 'Bekijk tijdstippen in het verleden en de toekomst; de volledige datum staat in de tooltip.',
  },
  {
    names: ['Table', 'TableHeader', 'TableBody', 'TableRow', 'TableHead', 'TableCell'],
    id: 'example-table',
    vak: 'gegevens',
    text: 'Alle tabelonderdelen in één voorbeeld.',
  },
  { names: ['StatusBadge'], id: 'example-badges', vak: 'meldingen', text: 'Alle vijf toonvarianten naast elkaar.' },
  {
    names: ['Text', 'Heading', 'Stack', 'Inline'],
    id: 'example-typografie',
    vak: 'layout',
    text: 'Typografie en afstand uit componenten: tekstgrootte, toon en gewicht, koppen per niveau en verticale of horizontale stapels.',
  },
  {
    names: ['TokenSwatch', 'TypeSample'],
    id: 'example-tokens',
    vak: 'basis',
    text: 'Elke kleur, tekstmaat, gewicht en het monolettertype; dichtheid, lagen en beweging als klasse en token.',
  },
  { names: ['Section'], id: 'example-layout', vak: 'layout', text: 'De benoemde voorbeeldblokken gebruiken Section.' },
  {
    names: ['ThemeScope'],
    id: 'example-componenttokens',
    vak: 'basis',
    text: 'Kies boven de tabbladen een thema: alle voorbeelden staan dan in een ThemeScope met dat thema.',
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
