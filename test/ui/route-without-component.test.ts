import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet } from '@tanstack/react-router';
import { RouterProvider } from '@tanstack/react-router';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import ts from 'typescript';
import { describe, expect, test } from 'vitest';

// Spec screen-check: an address whose route sets no `component` needs no entry in the table of screens. That holds only
// while such a route shows nothing of its own.
const ROUTER = path.join(import.meta.dirname, '../../src/web/lib/router.ts');

const layout = () => createElement('div', null, 'layout', createElement(Outlet));
const own = () => createElement('p', null, 'own screen');

async function rendered(address: string): Promise<string> {
  const root = createRootRoute({ component: layout });
  const bare = createRoute({ getParentRoute: () => root, path: '/bare' });
  const full = createRoute({ getParentRoute: () => root, path: '/full', component: own });
  const router = createRouter({
    routeTree: root.addChildren([bare, full]),
    history: createMemoryHistory({ initialEntries: [address] }),
  });
  await router.load();
  return renderToString(createElement(RouterProvider<typeof router>, { router })).replaceAll(/<!--.*?-->/g, '');
}

describe('screen-check/AC-29: a route without component', () => {
  test('screen-check/AC-29: renders only the layout around it', async () => {
    expect(await rendered('/bare')).toContain('<div>layout</div>');
  });

  test('screen-check/AC-29: a route with a component renders that too', async () => {
    expect(await rendered('/full')).toContain('<div>layout<p>own screen</p></div>');
  });
});

/** The options of every `createRouter(…)` call, by name; a spread is followed into the objects it can give. */
function routerOptions(text: string): string[] {
  const names: string[] = [];
  const fromObject = (node: ts.Node): void => {
    if (ts.isObjectLiteralExpression(node)) {
      for (const property of node.properties) {
        if (ts.isSpreadAssignment(property)) fromObject(property.expression);
        else names.push(property.name.getText().replaceAll(/['"]/g, ''));
      }
      return;
    }
    ts.forEachChild(node, fromObject);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && node.expression.getText() === 'createRouter') node.arguments.forEach(fromObject);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('router.ts', text, ts.ScriptTarget.Latest, true));
  return names;
}

test.each([
  'createRouter({ routeTree, defaultComponent: Page });',
  "createRouter({ routeTree, 'defaultComponent': Page });",
  'createRouter({ routeTree, defaultComponent });',
  'createRouter({ routeTree, ...(on ? { defaultComponent: Page } : {}) });',
])('screen-check/AC-29: the reading of the router options finds it in %s', (sample) => {
  expect(routerOptions(sample)).toContain('defaultComponent');
});

test('screen-check/AC-29: the router of the app sets no defaultComponent', () => {
  const names = routerOptions(readFileSync(ROUTER, 'utf8'));

  expect(names).toContain('routeTree');
  expect(names).not.toContain('defaultComponent');
});
