// The tabs of the catalogue, in this order (spec designsystem-toolbox). The id is in the search parameter `vak`.
export const vakken = [
  { id: 'basis', label: 'Basis' },
  { id: 'acties', label: 'Acties' },
  { id: 'formulieren', label: 'Formulieren' },
  { id: 'meldingen', label: 'Meldingen en status' },
  { id: 'gegevens', label: 'Gegevens tonen' },
  { id: 'layout', label: 'Navigatie en layout' },
  { id: 'schillen', label: 'Schillen' },
  { id: 'patronen', label: 'Patronen' },
] as const;

export type VakId = (typeof vakken)[number]['id'];

const FIRST: VakId = 'basis';

// An unknown or missing value opens the first tab.
export function vakFrom(value: string | undefined): VakId {
  return vakken.find((vak) => vak.id === value)?.id ?? FIRST;
}

export function vakLabel(id: VakId): string {
  return vakken.find((vak) => vak.id === id)?.label ?? id;
}
