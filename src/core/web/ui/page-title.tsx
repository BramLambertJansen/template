import { useDocumentTitle } from '../lib/document-title.ts';
import { cn } from './cn.ts';

// The only h1 of a screen (PageHeader, CenteredCard, RouteError): also sets the page title. tabIndex -1 so the shell
// can move the focus here after a route change (WCAG 2.4.3). Deliberate exception to "focusring nooit uit": the h1 is
// not interactive and not reachable with Tab; the focus is there only so a screen reader announces the new title.
interface PageTitleProps {
  readonly title: string;
  readonly className?: string;
  // false: do not set a page title (an example on /design-system next to the real heading).
  readonly documentTitle?: boolean;
  readonly preview?: boolean;
}

/** @purpose The only main heading of a screen, also set as the browser tab name. Also: h1, document title, headline. */
export function PageTitle({ title, className, documentTitle = true, preview = false }: PageTitleProps) {
  useDocumentTitle(documentTitle && !preview ? title : null);
  const Heading = preview ? 'h3' : 'h1';
  return (
    <Heading tabIndex={-1} className={cn('focus:outline-none', className)}>
      {title}
    </Heading>
  );
}
