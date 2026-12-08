import { useEffect } from 'react';

// Page title per screen (WCAG 2.4.2): "<scherm> · <app>". The app name is in src/web/index.html once (<title>) and
// is read when this module loads, before the first screen overwrites it.
const appName = typeof document === 'undefined' ? '' : document.title;

export function formatDocumentTitle(title: string, app: string): string {
  return app === '' || app === title ? title : `${title} · ${app}`;
}

// null: this element sets no title (e.g. a sample PageHeader in the catalogue).
export function useDocumentTitle(title: string | null): void {
  useEffect(() => {
    if (title !== null) document.title = formatDocumentTitle(title, appName);
  }, [title]);
}
