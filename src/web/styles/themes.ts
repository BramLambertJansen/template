import { defineThemes } from '#core/web/lib/theme-register.ts';

// The app themes of this app (spec app-thema, part C): name (kebab-case) → label for a picker. Every theme has a block
// `[data-app-theme='<naam>']` in theme.css (and optionally a dark block); test/ui/themas.test.ts keeps both equal.
// The template ships two examples; an app removes or replaces them. Without a theme :root applies.
export const themes = defineThemes({
  strak: { label: 'Strak' },
  zacht: { label: 'Zacht' },
});
