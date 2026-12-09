import { assert } from '#core/shared/assert.ts';

// The registry of the app themes (spec app-thema, part C): name (kebab-case) → label for a picker. The app creates it in
// src/web/styles/themes.ts and passes it on (main.tsx); core never imports the registry (R-LAYER-02). Without DOM:
// test/ui/themas.test.ts loads the registry in the node tests. Use it via theme.ts, which re-exports this.
export interface ThemeDefinition {
  readonly label: string;
}
export type ThemeRegister = Readonly<Record<string, ThemeDefinition>>;

const THEME_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

export function defineThemes<const T extends ThemeRegister>(themes: T): T {
  for (const name of Object.keys(themes)) assert(THEME_NAME.test(name), `Themanaam niet in kebab-case: ${name}`);
  return themes;
}
