import { appExamples } from '../app-examples/examples.tsx';

// The tabs of the catalogue, in this order (spec designsystem-toolbox). The id is in the search parameter `vak`.
export const sections = [
  { id: 'basis', label: 'Basics' },
  { id: 'acties', label: 'Actions' },
  { id: 'formulieren', label: 'Forms' },
  { id: 'meldingen', label: 'Notices and status' },
  { id: 'gegevens', label: 'Data display' },
  { id: 'layout', label: 'Navigation and layout' },
  { id: 'schillen', label: 'Shells' },
  { id: 'patronen', label: 'Patterns' },
] as const;

export type KitSectionId = (typeof sections)[number]['id'];
export type SectionId = KitSectionId | 'eigen';

// The tab for the examples of the app, only there when it has one.
export const OWN_SECTION = { id: 'eigen', label: 'Own components' } as const;

export const tabs: readonly { readonly id: SectionId; readonly label: string }[] =
  appExamples.length === 0 ? sections : [...sections, OWN_SECTION];

const FIRST: SectionId = 'basis';

// An unknown or missing value opens the first tab.
export function sectionFrom(value: string | undefined): SectionId {
  return tabs.find((section) => section.id === value)?.id ?? FIRST;
}

export function sectionLabel(id: SectionId): string {
  return tabs.find((section) => section.id === id)?.label ?? id;
}
