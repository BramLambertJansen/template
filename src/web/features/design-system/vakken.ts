import { appExamples } from '../app-examples/examples.tsx';

// The tabs of the catalogue, in this order (spec designsystem-toolbox). The id is in the search parameter `vak`.
export const vakken = [
  { id: 'basis', label: 'Basics' },
  { id: 'acties', label: 'Actions' },
  { id: 'formulieren', label: 'Forms' },
  { id: 'meldingen', label: 'Notices and status' },
  { id: 'gegevens', label: 'Data display' },
  { id: 'layout', label: 'Navigation and layout' },
  { id: 'schillen', label: 'Shells' },
  { id: 'patronen', label: 'Patterns' },
] as const;

export type KitVakId = (typeof vakken)[number]['id'];
export type VakId = KitVakId | 'eigen';

// The tab for the examples of the app, only there when it has one.
export const OWN_VAK = { id: 'eigen', label: 'Own components' } as const;

export const tabs: readonly { readonly id: VakId; readonly label: string }[] =
  appExamples.length === 0 ? vakken : [...vakken, OWN_VAK];

const FIRST: VakId = 'basis';

// An unknown or missing value opens the first tab.
export function vakFrom(value: string | undefined): VakId {
  return tabs.find((vak) => vak.id === value)?.id ?? FIRST;
}

export function vakLabel(id: VakId): string {
  return tabs.find((vak) => vak.id === id)?.label ?? id;
}
