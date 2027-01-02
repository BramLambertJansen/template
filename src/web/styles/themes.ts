import { defineThemes } from '#core/web/lib/theme-register.ts';
import { themeLabels } from '#web/copy/ui.ts';

// The app themes of this app (spec app-thema, part C): name (kebab-case) → label for a picker. Every theme has a block
// `[data-app-theme='<name>']` in theme.css (and optionally a dark block); test/ui/themes.test.ts keeps both equal.
// The template ships one example; an app removes or replaces it. Without a theme :root applies.
export const themes = defineThemes({
  podium: { label: themeLabels.podium },
});
