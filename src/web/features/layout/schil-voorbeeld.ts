import { z } from 'zod';
import type { Permission } from '#shared/permissions.ts';
import { copy } from '#web/copy/ui.ts';
import type { NavItem } from '#web/ui/index.ts';

// Sample data for the shell switch on /design-system (spec schillen, R-WEB-08): the choice is in the URL
// (?schil=topbalk&items=9), AppLayout then renders the chosen shell with this example navigation. Data only; the shells
// themselves are verbatim in app-layout.tsx. Here and not in features/design-system, so the catalogue stays lazy; the
// vak ids are therefore verbatim here and schil-voorbeeld.test.ts compares them with vakken.ts (AC-19).

export const SHELL_PATH = '/design-system';

// Spec release-versie: on /design-system no buildInfo and so no footer; the page makes no call outside /api/me
// (design-system/AC-10, R-WEB-08).
export function showsBuildInfo(pathname: string): boolean {
  return pathname !== SHELL_PATH && pathname !== `${SHELL_PATH}/`;
}

// Search parameters besides q and vak in src/web/routes/_app/design-system.tsx; an unknown value drops out (.catch).
// items is a number in the URL (the router reads "9" as a number).
export const shellSearch = {
  schil: z.enum(['sidebar', 'topbalk']).optional().catch(undefined),
  items: z.coerce
    .number()
    .pipe(z.union([z.literal(3), z.literal(9)]))
    .optional()
    .catch(undefined),
};

const shellSearchSchema = z.object(shellSearch);

export interface ShellChoice {
  readonly schil: 'sidebar' | 'topbalk';
  readonly items: 3 | 9;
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
  { vak: 'schillen', label: copy.schillen.voorbeeld.schillen },
  { vak: 'basis', label: copy.schillen.voorbeeld.basis },
  { vak: 'acties', label: copy.schillen.voorbeeld.acties },
  { vak: 'formulieren', label: copy.schillen.voorbeeld.formulieren },
  { vak: 'meldingen', label: copy.schillen.voorbeeld.meldingen },
  { vak: 'gegevens', q: 'Table', label: copy.schillen.voorbeeld.tabellen },
  { vak: 'gegevens', q: 'Card', label: copy.schillen.voorbeeld.kaarten },
  { vak: 'layout', label: copy.schillen.voorbeeld.layout },
  { vak: 'patronen', label: copy.schillen.voorbeeld.patronen },
] as const satisfies readonly { readonly vak: string; readonly q?: string; readonly label: string }[];

// The href keeps the choice: /design-system?schil=topbalk&items=9&vak=formulieren.
export function exampleHref(choice: ShellChoice, item: { readonly vak: string; readonly q?: string }): string {
  const params = new URLSearchParams({ schil: choice.schil, items: String(choice.items), vak: item.vak });
  if (item.q !== undefined) params.set('q', item.q);
  return `${SHELL_PATH}?${params.toString()}`;
}

export function exampleNav(choice: ShellChoice): NavItem<Permission>[] {
  return EXAMPLE_ITEMS.slice(0, choice.items).map((item) => ({
    label: item.label,
    href: exampleHref(choice, item),
    permission: 'design-system:read',
  }));
}
