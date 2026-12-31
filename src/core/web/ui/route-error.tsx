import { useRouter, type ErrorComponentProps } from '@tanstack/react-router';
import { useDocumentTitle } from '../lib/document-title.ts';
import { ForbiddenError } from '../lib/guard.ts';
import { Button } from './button.tsx';
import { ErrorReference } from './error-reference.tsx';
import { PageTitle } from './page-title.tsx';
import { useErrorText } from './error-texts.tsx';
import { useInsideFrame } from './shell-frame.tsx';
import { useUiTexts } from './ui-language.tsx';

// Inside a shell (a child route of _app) the frame already renders the only main; as a preview a surrounding page
// exists.
function useContainer(preview: boolean): 'div' | 'main' {
  const inside = useInsideFrame();
  return preview || inside ? 'div' : 'main';
}

// ErrorBoundary of every route (framework §5, via defaultErrorComponent of the router). Shows only a text for the
// error code, never the error itself. No permission: the fixed text from the spec, without "opnieuw proberen".
/** @purpose Fallback screen when a page crashes or is not allowed. Also: error boundary, forbidden, failure, retry. */
export function RouteError({ error, reset, preview = false }: ErrorComponentProps & { readonly preview?: boolean }) {
  const errorText = useErrorText();
  const router = useRouter();
  const uiTexts = useUiTexts();
  const forbidden = error instanceof ForbiddenError;
  // Without an h1 (fixed spec text), but with its own page title: otherwise the one of the previous screen stays.
  useDocumentTitle(forbidden && !preview ? uiTexts.forbiddenTitle : null);
  const Container = useContainer(preview);
  if (forbidden) {
    return (
      <Container className="p-6">
        <p role="alert" className="text-foreground">
          {errorText({ code: 'FORBIDDEN' })}
        </p>
      </Container>
    );
  }
  return (
    <Container className="flex flex-col items-start gap-3 p-6">
      <PageTitle title={uiTexts.errorTitle} preview={preview} className="text-2xl font-semibold tracking-title" />
      <p role="alert" className="text-destructive">
        {errorText(error)}
      </p>
      <ErrorReference error={error} />
      {/* invalidate reloads the loaders and clears the error; reset() alone would show the old error again. */}
      <Button
        variant="outline"
        onClick={() => {
          if (preview) reset();
          else void router.invalidate();
        }}
      >
        {uiTexts.retry}
      </Button>
    </Container>
  );
}

/** @purpose Screen for an address that leads nowhere. Also: 404, missing page, unknown url. */
export function NotFound({ preview = false }: { readonly preview?: boolean; readonly isNotFound?: boolean }) {
  const Container = useContainer(preview);
  const uiTexts = useUiTexts();
  return (
    <Container className="p-6">
      <PageTitle title={uiTexts.notFoundTitle} preview={preview} className="text-2xl font-semibold tracking-title" />
    </Container>
  );
}
