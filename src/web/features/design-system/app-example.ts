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

// The entries that are wrong, empty = fine. `kit`: the ids and names of the kit groups; `components`: every name in the
// index.
export function invalidAppExamples(own: readonly AppExample[], known: KnownExamples): string[] {
  throw new Error('not built', { cause: { own, known } });
}
