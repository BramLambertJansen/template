import { useState } from 'react';
import { ApiError } from '#core/web/lib/api-client.ts';
import { ForbiddenError } from '#core/web/lib/guard.ts';
import { AsyncStatesExample } from './async-states-example.tsx';
import { CenteredCard, ErrorReference, NotFound, RouteError, Section } from '#web/ui/kit.ts';

// Fictional requestId: sample data only (R-WEB-08), as the server gives it (spec foutreferentie).
const exampleReferenceError = new ApiError('INTERNAL_ERROR', 500, '3f6c2a9e-1b4d-4c8e-9a7f-2d5e8b1c0a64');

function ErrorExamples() {
  const [retried, setRetried] = useState(false);
  return (
    <div className="flex flex-col gap-4">
      <RouteError
        preview
        error={new Error('Example')}
        reset={() => {
          setRetried(true);
        }}
      />
      {retried ? <p role="status">Tried again (example).</p> : null}
      <RouteError preview error={new ForbiddenError()} reset={() => undefined} />
      <NotFound preview />
    </div>
  );
}

// Own section: CopyButton always renders an (empty) status, which does not belong in the region "RouteError and NotFound".
function ErrorReferenceExamples() {
  return (
    <div className="flex flex-col gap-4">
      <RouteError preview error={exampleReferenceError} reset={() => undefined} />
      <ErrorReference error={exampleReferenceError} />
    </div>
  );
}

export function CenteredCardSection() {
  return (
    <Section
      id="example-centered"
      title="CenteredCard"
      description="A screen without the app layout, such as signing in."
      framed
    >
      <CenteredCard preview title="Sign in" description="An example of a screen without the app layout.">
        <p>The content of the card.</p>
      </CenteredCard>
    </Section>
  );
}

export function AsyncAndErrorSections() {
  return (
    <>
      <Section
        id="example-async"
        title="AsyncView"
        description="Show loading, error, empty and result in one way."
        framed
      >
        <AsyncStatesExample />
      </Section>
      <Section
        id="example-errors"
        title="RouteError and NotFound"
        description="Error screens: something went wrong, no access, not found."
        framed
      >
        <ErrorExamples />
      </Section>
      <Section
        id="example-error-reference"
        title="ErrorReference"
        description="A server error with a reference that the user can copy for support."
        framed
      >
        <ErrorReferenceExamples />
      </Section>
    </>
  );
}
