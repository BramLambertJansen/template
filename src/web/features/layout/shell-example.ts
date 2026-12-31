import { Blocks, Compass, CreditCard, PanelsTopLeft, Shapes, Table2, TextCursorInput, Zap } from 'lucide-react';
import { z } from 'zod';
import type { Permission } from '#shared/permissions.ts';
import { copy } from '#web/copy/ui.ts';
import type { NavItem } from '#web/ui/index.ts';

// Sample data for the shell switch on /design-system (spec schillen, R-WEB-08): the choice is in the URL
// (?schil=topbalk&items=9), AppLayout then renders the chosen shell with this example navigation. Data only; the shells
// themselves are verbatim in app-layout.tsx. Here and not in features/design-system, so the catalogue stays lazy; the
// vak ids are therefore verbatim here and shell-example.test.ts compares them with sections.ts (AC-19).

export const SHELL_PATH = '/design-system';

// Spec release-versie: on /design-system no buildInfo and so no footer; the page makes no call outside /api/me
// (design-system/AC-10, R-WEB-08).
export function showsBuildInfo(pathname: string): boolean {
  return pathname !== SHELL_PATH && pathname !== `${SHELL_PATH}/`;
}

// Search parameters besides q and vak in src/web/routes/_app/design-system.tsx; an unknown value drops out (.catch).
// items is a number in the URL (the router reads "9" as a number), or "groups": nine items with groups and counters
// (spec schillen, part C), only through the URL.
export const shellSearch = {
  schil: z.enum(['sidebar', 'topbalk']).optional().catch(undefined),
  items: z
    .union([z.literal('groups'), z.coerce.number().pipe(z.union([z.literal(3), z.literal(9)]))])
    .optional()
    .catch(undefined),
};

const shellSearchSchema = z.object(shellSearch);

export interface ShellChoice {
  readonly schil: 'sidebar' | 'topbalk';
  readonly items: 3 | 9 | 'groups';
}

// The choice on /design-system, only for whoever may see the catalogue; elsewhere or without a shell: null (ordinary
// navigation).
export function shellChoice(pathname: string, search: unknown, mayUseCatalog: boolean): ShellChoice | null {
  if (pathname !== SHELL_PATH || !mayUseCatalog) return null;
  const parsed = shellSearchSchema.safeParse(search);
  if (!parsed.success || parsed.data.schil === undefined) return null;
  return { schil: parsed.data.schil, items: parsed.data.items ?? 3 };
}

// Nine items on eight tabs: Tabellen and Kaarten both point to Gegevens tonen and differ in q, so every
// item has its own href and exactly one item is active (NavLink with search parameters, AC-18). The first three form
// the choice "3 items".
export const EXAMPLE_ITEMS = [
  { vak: 'schillen', label: copy.shells.example.shells },
  { vak: 'basis', label: copy.shells.example.basis },
  { vak: 'acties', label: copy.shells.example.acties },
  { vak: 'formulieren', label: copy.shells.example.formulieren },
  { vak: 'meldingen', label: copy.shells.example.meldingen },
  { vak: 'gegevens', q: 'Table', label: copy.shells.example.tabellen },
  { vak: 'gegevens', q: 'Card', label: copy.shells.example.kaarten },
  { vak: 'layout', label: copy.shells.example.layout },
  { vak: 'patronen', label: copy.shells.example.patronen },
] as const satisfies readonly { readonly vak: string; readonly q?: string; readonly label: string }[];

// The href keeps the choice: /design-system?schil=topbalk&items=9&vak=formulieren.
export function exampleHref(choice: ShellChoice, item: { readonly vak: string; readonly q?: string }): string {
  const params = new URLSearchParams({ schil: choice.schil, items: String(choice.items), vak: item.vak });
  if (item.q !== undefined) params.set('q', item.q);
  return `${SHELL_PATH}?${params.toString()}`;
}

const groups = copy.exampleGroups;

// What ?items=groups adds to the nine items, in their order: two without a group, then two groups. One item has no
// icon, so a collapsed column shows its first letter; a counter of 0 shows nothing.
const GROUPED: readonly Partial<NavItem<Permission>>[] = [
  { icon: PanelsTopLeft },
  { icon: Shapes },
  { icon: Zap, group: groups.building, counter: { value: 2, label: groups.newActions } },
  { icon: TextCursorInput, group: groups.building, counter: { value: 0, label: '' } },
  { group: groups.building },
  { icon: Table2, group: groups.building, counter: { value: 120, label: groups.tables } },
  { icon: CreditCard, group: groups.pages, counter: { value: 7, label: groups.cards } },
  { icon: Compass, group: groups.pages },
  { icon: Blocks, group: groups.pages },
];

export function exampleNav(choice: ShellChoice): NavItem<Permission>[] {
  const count = choice.items === 'groups' ? EXAMPLE_ITEMS.length : choice.items;
  return EXAMPLE_ITEMS.slice(0, count).map((item, index) => ({
    ...(choice.items === 'groups' ? GROUPED[index] : {}),
    label: item.label,
    href: exampleHref(choice, item),
    permission: 'design-system:read',
  }));
}
