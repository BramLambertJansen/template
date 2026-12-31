// Whether the side menu is collapsed (spec schillen, part C): a preference of this browser like light or dark
// (lib/theme.ts), so not in the URL. On <html> it holds until the page reloads, also when storage refuses.
const STORAGE_KEY = 'menu-collapsed';

export function storedMenuCollapsed(root: HTMLElement = document.documentElement): boolean {
  const held = root.dataset['menuCollapsed'];
  if (held !== undefined) return held === 'true';
  try {
    return localStorage.getItem(STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function storeMenuCollapsed(collapsed: boolean, root: HTMLElement = document.documentElement): void {
  root.dataset['menuCollapsed'] = String(collapsed);
  try {
    localStorage.setItem(STORAGE_KEY, String(collapsed));
  } catch {
    // Not stored; the choice still holds until the page reloads.
  }
}
