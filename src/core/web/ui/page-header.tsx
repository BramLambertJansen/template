import type { ReactNode } from 'react';
import { PageTitle } from './page-title.tsx';

// Title of a screen inside a shell (the only h1), with actions on the right; below it on narrow screens.
interface PageHeaderProps {
  readonly title: string;
  readonly actions?: ReactNode;
  // false: does not set the page title (only for an example next to the real heading, as on /design-system).
  readonly documentTitle?: boolean;
  // Example next to the real heading: h3 instead of h1 and no page title. Separate from documentTitle.
  readonly preview?: boolean;
}

/** @purpose Top of a screen with its title and the main buttons. Also: heading, page actions, toolbar, new button. */
export function PageHeader({ title, actions, documentTitle = true, preview = false }: PageHeaderProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <PageTitle
        title={title}
        documentTitle={documentTitle}
        preview={preview}
        className="text-2xl font-semibold tracking-tight"
      />
      {actions === undefined ? null : <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
