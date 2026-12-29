import { uiTexts } from '../copy/ui.ts';
import { coreErrorTexts } from '../copy/errors.ts';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { ApiError } from '../lib/api-client.ts';
import { ForbiddenError } from '../lib/guard.ts';
import { ErrorTextsProvider } from './error-texts.tsx';
import { RouteError } from './route-error.tsx';

afterEach(cleanup);

const id = '3f6c2a9e-1b4d-4c8e-9a7f-2d5e8b1c0a64';

// A route whose loader fails with the given error; RouteError is the ErrorBoundary.
function show(error: Error) {
  const root = createRootRoute({ component: Outlet });
  const route = createRoute({
    getParentRoute: () => root,
    path: '/lijst',
    loader: () => Promise.reject(error),
    component: () => 'lijst geladen',
  });
  const router = createRouter({
    routeTree: root.addChildren([route]),
    history: createMemoryHistory({ initialEntries: ['/lijst'] }),
    defaultErrorComponent: RouteError,
  });
  return render(
    <ErrorTextsProvider
      texts={{
        FORBIDDEN: coreErrorTexts.FORBIDDEN,
        INTERNAL_ERROR: 'Er ging iets mis.',
        NOT_FOUND: 'Niet gevonden.',
      }}
    >
      <RouterProvider router={router} />
    </ErrorTextsProvider>,
  );
}

function follows(first: Element, second: Element): boolean {
  return (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}

async function settled(container: HTMLElement): Promise<number> {
  await screen.findAllByRole('alert');
  return container.querySelectorAll('*').length;
}

describe('RouteError: foutreferentie', () => {
  test('foutreferentie/AC-7: na de foutzin "Referentie: <id>" en de kopieerknop, vóór "Opnieuw proberen"', async () => {
    show(new ApiError('INTERNAL_ERROR', 500, id));

    const sentence = await screen.findByText('Er ging iets mis.');
    const reference = screen.getByText(
      (_, element) => element?.tagName === 'P' && element.textContent === `${uiTexts.errorReference} ${id}`,
    );
    const copy = screen.getByRole('button', { name: uiTexts.copyErrorReference });
    const retry = screen.getByRole('button', { name: uiTexts.retry });

    expect(sentence.contains(reference)).toBe(false);
    expect(follows(sentence, reference)).toBe(true);
    expect(follows(reference, copy)).toBe(true);
    expect(follows(copy, retry)).toBe(true);
  });

  test('foutreferentie/AC-8: geen rechten toont geen referentie', async () => {
    show(new ForbiddenError());

    expect((await screen.findByRole('alert')).textContent).toBe(coreErrorTexts.FORBIDDEN);
    expect(document.body.textContent).not.toContain(uiTexts.errorReference.replace(/:$/, ''));
    expect(screen.queryByRole('button', { name: uiTexts.copyErrorReference })).toBeNull();
  });

  test('foutreferentie/AC-8: een 404 met geldige id toont geen referentie en geen extra element', async () => {
    const withId = await settled(show(new ApiError('NOT_FOUND', 404, id)).container);
    expect(document.body.textContent).not.toContain(uiTexts.errorReference.replace(/:$/, ''));
    expect(screen.queryByRole('button', { name: uiTexts.copyErrorReference })).toBeNull();
    cleanup();

    const withoutId = await settled(show(new ApiError('NOT_FOUND', 404)).container);
    expect(withId).toBe(withoutId);
  });

  test('foutreferentie/AC-8: een 500 zonder id toont geen referentie en geen extra element', async () => {
    const withoutId = await settled(show(new ApiError('INTERNAL_ERROR', 500)).container);
    expect(document.body.textContent).not.toContain(uiTexts.errorReference.replace(/:$/, ''));
    expect(screen.queryByRole('button', { name: uiTexts.copyErrorReference })).toBeNull();
    cleanup();

    // An error that is not an ApiError got, and still gets, the existing display.
    const plain = await settled(show(new Error('x')).container);
    expect(withoutId).toBe(plain);
  });
});
