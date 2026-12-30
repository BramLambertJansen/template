import type { ReactNode } from 'react';

// Applies an app theme to a part of the app (spec app-thema, part C): components inside it use the tokens of that
// theme, outside it those of the document. `display: contents`: the wrapper adds no box to the layout. Without a theme
// (null) the subtree inherits the theme of the document. Toasts (ToastProvider) sit outside every scope and follow the
// document.
/** @purpose Gives part of the app its own colour theme. Also: branding, tenant colours, skin, override. */
export function ThemeScope({ theme, children }: { readonly theme: string | null; readonly children: ReactNode }) {
  return (
    <div data-app-theme={theme ?? undefined} className="contents">
      {children}
    </div>
  );
}
