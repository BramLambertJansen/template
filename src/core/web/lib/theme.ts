import { uiTexts, type UiTexts } from '../copy/ui.ts';
import type { ThemeRegister } from './theme-register.ts';

// Light or dark theme (framework §7: dark mode via [data-theme=dark] on <html>). The choice is kept in this browser;
// without a choice the theme is light. localStorage can be missing or refuse (private window): then the choice holds only now.
export type Theme = 'light' | 'dark';

const STORAGE_KEY = 'thema';
// Spec app-thema (part C): the app theme is a separate axis next to light and dark, with its own key.
const APP_THEME_KEY = 'app-thema';

export function currentTheme(root: HTMLElement = document.documentElement): Theme {
  return root.dataset['theme'] === 'dark' ? 'dark' : 'light';
}

export function currentAppTheme(root: HTMLElement = document.documentElement): string | null {
  return root.dataset['appTheme'] ?? null;
}

export function setTheme(theme: Theme, root: HTMLElement = document.documentElement): void {
  root.dataset['theme'] = theme;
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Not stored; the theme still holds until the page reloads.
  }
}

// The registry (defineThemes) lives in theme-register.ts, without DOM, so the node tests can load it too.
export { defineThemes, type ThemeDefinition, type ThemeRegister } from './theme-register.ts';

// Own key of the registry (not an inherited one such as `constructor`).
const known = (themes: ThemeRegister, name: string) => Object.hasOwn(themes, name);

function store(name: string | null): void {
  try {
    if (name === null) localStorage.removeItem(APP_THEME_KEY);
    else localStorage.setItem(APP_THEME_KEY, name);
  } catch {
    // Not stored; the theme still holds until the page reloads.
  }
}

// Sets the app theme on the whole document and stores the choice; null or a name outside the registry = no theme.
export function setAppTheme(
  name: string | null,
  themes: ThemeRegister,
  root: HTMLElement = document.documentElement,
): void {
  const theme = name !== null && known(themes, name) ? name : null;
  if (theme === null) delete root.dataset['appTheme'];
  else root.dataset['appTheme'] = theme;
  store(theme);
}

// At startup (main.tsx), before the first render: restore light/dark and the app theme. A stored name that is not (or no
// longer) in the registry is ignored and cleared.
export function applyStoredTheme(themes: ThemeRegister = {}, root: HTMLElement = document.documentElement): void {
  root.dataset['theme'] = storedTheme();
  const stored = read(APP_THEME_KEY);
  if (stored !== null && known(themes, stored)) root.dataset['appTheme'] = stored;
  else {
    delete root.dataset['appTheme'];
    if (stored !== null) store(null);
  }
}

// Options for a picker: first "Standaard" (no theme, value ''), then each theme; empty if the registry is empty.
// A component passes the texts of the provider (useUiTexts()).
export function themeOptions(
  themes: ThemeRegister,
  texts: Pick<UiTexts, 'defaultAppTheme'> = uiTexts,
): { readonly value: string; readonly label: string }[] {
  const entries = Object.entries(themes).map(([value, { label }]) => ({ value, label }));
  return entries.length === 0 ? [] : [{ value: '', label: texts.defaultAppTheme }, ...entries];
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storedTheme(): Theme {
  return read(STORAGE_KEY) === 'dark' ? 'dark' : 'light';
}
