import type { ReactNode } from 'react';

// The shape of an app's own example in the catalogue (spec kit-and-app-parts, PR 4a). Only type imports.
export interface AppExample {
  // The components it shows, as in the index.
  readonly names: readonly string[];
  // The id of its `Section`, so "Toon" can focus it.
  readonly id: string;
  // One sentence for the index, as in the kit groups.
  readonly text: string;
  readonly content: ReactNode;
}

interface KnownExamples {
  readonly kit: { readonly ids: readonly string[]; readonly names: readonly string[] };
  readonly components: readonly string[];
}

// The entries that are wrong, empty = fine. `kit`: every id the kit uses on the page and the names of the kit groups;
// `components`: every name in the index.
export function invalidAppExamples(own: readonly AppExample[], known: KnownExamples): string[] {
  const seen = new Set<string>();
  const shown = new Set<string>();
  return own.flatMap(({ id, names }) => {
    const wrong: string[] = [];
    if (seen.has(id)) wrong.push(`${id}: id is used twice`);
    seen.add(id);
    if (known.kit.ids.includes(id)) wrong.push(`${id}: id is taken by the kit`);
    for (const name of names) {
      if (known.kit.names.includes(name)) wrong.push(`${name}: has a kit example`);
      else if (!known.components.includes(name)) wrong.push(`${name}: no such component`);
      else if (shown.has(name)) wrong.push(`${name}: has two own examples`);
    }
    // Added after the entry, so a name twice in one entry is not two examples.
    for (const name of names) shown.add(name);
    return wrong;
  });
}
