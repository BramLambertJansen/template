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
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { definePermissions } from '../../shared/can.ts';
import { baseRoles } from '../../shared/roles.ts';
import { ApiError } from '../lib/api-client.ts';
import { createGuard } from '../lib/guard.ts';
import { ErrorTextsProvider } from './error-texts.tsx';
import { NotFound, RouteError } from './route-error.tsx';

afterEach(cleanup);

// A router in miniature: guard in beforeLoad, ErrorBoundary and "niet gevonden" as the default for every route.
const permissions = definePermissions(baseRoles, { 'beheer:read': { roles: ['admin'] } });
const guard = createGuard({
  permissions,
  loadActor: () => Promise.resolve({ role: 'user', sessionStrength: 'password' }),
  loginPath: '/login',
});

function show(path: string, load: () => Promise<void> = () => Promise.resolve()) {
  const root = createRootRoute({ component: Outlet });
  const routes = [
    createRoute({
      getParentRoute: () => root,
      path: '/beheer',
      beforeLoad: guard('beheer:read'),
      component: () => 'beheer',
    }),
    createRoute({ getParentRoute: () => root, path: '/lijst', loader: load, component: () => 'list loaded' }),
  ];
  const router = createRouter({
    routeTree: root.addChildren(routes),
    history: createMemoryHistory({ initialEntries: [path] }),
    defaultErrorComponent: RouteError,
    defaultNotFoundComponent: NotFound,
  });
  render(
    <ErrorTextsProvider texts={{ FORBIDDEN: coreErrorTexts.FORBIDDEN, INTERNAL_ERROR: 'Something went wrong.' }}>
      <RouterProvider router={router} />
    </ErrorTextsProvider>,
  );
}

describe('RouteError and NotFound', () => {
  test('no permission: the fixed text from the spec, without "try again"', async () => {
    show('/beheer');

    expect((await screen.findByRole('alert')).textContent).toBe(coreErrorTexts.FORBIDDEN);
    expect(screen.queryByRole('button')).toBeNull();
  });

  test('an error in a route: the text for the code; trying again loads the route again', async () => {
    let calls = 0;
    show('/lijst', () => {
      calls += 1;
      return calls === 1 ? Promise.reject(new ApiError('INTERNAL_ERROR', 500)) : Promise.resolve();
    });

    expect((await screen.findByRole('alert')).textContent).toBe('Something went wrong.');
    fireEvent.click(screen.getByRole('button', { name: uiTexts.retry }));
    expect(await screen.findByText('list loaded')).toBeDefined();
  });

  test('an unknown path: "Page not found"', async () => {
    show('/does-not-exist');

    expect((await screen.findByRole('heading')).textContent).toBe(uiTexts.notFoundTitle);
  });

  test('every outcome sets its own page title (WCAG 2.4.2), also no permission without an h1', async () => {
    document.title = 'Home';
    show('/beheer');
    await screen.findByRole('alert');
    expect(document.title).toBe(uiTexts.forbiddenTitle);
    cleanup();

    show('/does-not-exist');
    await screen.findByRole('heading');
    expect(document.title).toBe(uiTexts.notFoundTitle);
  });
});
