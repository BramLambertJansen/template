import { createMemoryHistory } from '@tanstack/react-router';
import { describe, expect, test } from 'vitest';
import { AccountsPage } from '#core/web/account/accounts/accounts-page.tsx';
import type { AccountScreen } from '#core/web/account/create-account-web.ts';
import { InvitationPage } from '#core/web/account/invitation/invitation-page.tsx';
import { LoginPage } from '#core/web/account/login/login-page.tsx';
import { AccountPage } from '#core/web/account/own-account/account-page.tsx';
import { EmailConfirmPage } from '#core/web/account/own-account/email-confirm-page.tsx';
import { createQueryClient } from '#core/web/lib/query.ts';
import { account } from '#web/lib/account.ts';
import { createAppRouter } from '#web/lib/router.ts';

// Spec account-module, "Wrong path" (class kit): every module screen has a thin route file at the path in force.
interface RouteOptions {
  readonly beforeLoad?: unknown;
  readonly validateSearch?: unknown;
  readonly component?: unknown;
}
interface Registered {
  readonly path: string;
  readonly options: RouteOptions;
  // The options of the layouts around it, up to the root.
  readonly parents?: readonly RouteOptions[];
}
interface Screen {
  readonly name: AccountScreen;
  readonly path: string;
  readonly options: { readonly beforeLoad?: unknown; readonly validateSearch?: unknown };
  readonly component: unknown;
}

// Every message starts with the screen name.
function problems(screens: readonly Screen[], routes: readonly Registered[]): string[] {
  return screens.flatMap(({ name, path, options, component }) => {
    const found: string[] = [];
    const route = routes.find((candidate) => candidate.path === path);
    if (route === undefined) found.push(`${name}: no route at ${path}`);
    else {
      if (route.options.beforeLoad !== options.beforeLoad) found.push(`${name}: not the beforeLoad of account.routes`);
      if (route.options.validateSearch !== options.validateSearch) {
        found.push(`${name}: not the validateSearch of account.routes`);
      }
      if (route.options.component !== component) found.push(`${name}: not the screen of core`);
      // The path does not show a layout such as `_app`, whose guard would send a visitor without a session away.
      const open = PUBLIC[name] || options.beforeLoad === undefined;
      if (open && route.parents?.some((parent) => parent.beforeLoad !== undefined)) {
        found.push(`${name}: public, but inside a layout with a guard`);
      }
    }
    for (const other of routes) {
      if (other.path !== path && other.options.component === component) {
        found.push(`${name}: the screen is also at ${other.path}`);
      }
    }
    return found;
  });
}

// A new module screen is a compile error here.
const COMPONENTS: Readonly<Record<AccountScreen, unknown>> = {
  accounts: AccountsPage,
  invitation: InvitationPage,
  account: AccountPage,
  emailConfirm: EmailConfirmPage,
  login: LoginPage,
};

const NAMES: readonly AccountScreen[] = ['accounts', 'invitation', 'account', 'emailConfirm', 'login'];

// A new module screen is a compile error here too: public or not is a choice. By name, because login has a beforeLoad
// that is no guard; a screen without beforeLoad counts as public whatever stands here.
const PUBLIC: Readonly<Record<AccountScreen, boolean>> = {
  accounts: false,
  invitation: true,
  account: false,
  emailConfirm: false,
  login: true,
};

function screens(): Screen[] {
  return NAMES.map((name) => ({
    name,
    path: account.paths[name],
    options: account.routes[name],
    component: COMPONENTS[name],
  }));
}

const appRouter = () => createAppRouter(createQueryClient(), createMemoryHistory({ initialEntries: ['/'] }));

interface RouteNode {
  readonly fullPath: string;
  readonly options: RouteOptions;
  readonly parentRoute?: RouteNode;
}

function parentsOf({ parentRoute }: RouteNode): RouteOptions[] {
  return parentRoute === undefined ? [] : [parentRoute.options, ...parentsOf(parentRoute)];
}

function appRoutes(): Registered[] {
  return Object.values(appRouter().routesById).map((route: RouteNode) => ({
    path: route.fullPath,
    options: route.options,
    parents: parentsOf(route),
  }));
}

// The names of the paths without a page. `pages`: the keys of routesByPath, without the root and the pathless layouts,
// because those have the path '/' too.
function withoutPage(paths: Readonly<Record<string, string>>, pages: readonly string[]): string[] {
  return Object.keys(paths).filter((name) => !pages.includes(paths[name] ?? ''));
}

describe('registration of the module screens', () => {
  test('account-module/AC-10: every screen of the module has its route, and no other route has one', () => {
    expect(Object.keys(account.routes).sort()).toStrictEqual([...NAMES].sort());
    expect(problems(screens(), appRoutes())).toStrictEqual([]);
  });

  // The module sends the user to login, home and adminHome by href, so the compiler does not see a path without a route.
  test('account-module/AC-10: every path in force has a route, also of the screens of the app', () => {
    const pages = Object.keys(appRouter().routesByPath);

    expect(withoutPage({ ...account.paths }, pages)).toStrictEqual([]);
    expect(
      withoutPage(
        { ...account.paths },
        pages.filter((page) => page !== '/'),
      ),
    ).toStrictEqual(['home']);
  });

  const OPTIONS = { beforeLoad: () => undefined, validateSearch: () => ({}) };
  const PAGE = () => null;
  const SCREEN: Screen = { name: 'accounts', path: '/admin/accounts', options: OPTIONS, component: PAGE };
  const GOOD: Registered = { path: '/admin/accounts', options: { ...OPTIONS, component: PAGE } };

  test('account-module/AC-10: a complete registration has no problem (control)', () => {
    expect(problems([SCREEN], [GOOD])).toStrictEqual([]);
  });

  test('account-module/AC-10: a route without the spread is named with the screen (control)', () => {
    expect(problems([SCREEN], [{ path: '/admin/accounts', options: { component: PAGE } }])).toStrictEqual([
      'accounts: not the beforeLoad of account.routes',
      'accounts: not the validateSearch of account.routes',
    ]);
  });

  test('account-module/AC-10: a public screen inside a layout with a guard is named with the screen (control)', () => {
    const open: Screen = { ...SCREEN, name: 'invitation', options: {} };
    const route: Registered = { path: open.path, options: { component: PAGE }, parents: [{}, OPTIONS] };

    expect(problems([open], [route])).toStrictEqual(['invitation: public, but inside a layout with a guard']);
    expect(problems([open], [{ ...route, parents: [{}] }])).toStrictEqual([]);
    // The walk to the parents sees the real layout, otherwise the check above would never find one.
    const accounts = appRoutes().find((candidate) => candidate.path === account.paths.accounts);
    expect(accounts?.parents?.some((parent) => parent.beforeLoad !== undefined)).toBe(true);
  });

  test('account-module/AC-10: a screen without beforeLoad inside a layout with a guard is named too (control)', () => {
    // `accounts` is not public by name.
    const bare: Screen = { ...SCREEN, options: {} };
    const route: Registered = { path: bare.path, options: { component: PAGE }, parents: [{}, OPTIONS] };

    expect(problems([bare], [route])).toStrictEqual(['accounts: public, but inside a layout with a guard']);
    // With its own guard it may stand there.
    expect(problems([SCREEN], [{ ...GOOD, parents: [{}, OPTIONS] }])).toStrictEqual([]);
  });

  test('account-module/AC-90: a login route inside a layout with a guard is named, although login has a beforeLoad', () => {
    const login: Screen = { ...SCREEN, name: 'login', path: '/login' };
    const route: Registered = { path: '/login', options: GOOD.options, parents: [{}, OPTIONS] };

    expect(problems([login], [route])).toStrictEqual(['login: public, but inside a layout with a guard']);
    expect(problems([login], [{ ...route, parents: [{}] }])).toStrictEqual([]);
  });

  test('account-module/AC-10: another screen at the path is named with the screen (control)', () => {
    expect(problems([SCREEN], [{ ...GOOD, options: { ...OPTIONS, component: () => null } }])).toStrictEqual([
      'accounts: not the screen of core',
    ]);
  });

  test('account-module/AC-10: a path without a route is named with the screen (control)', () => {
    expect(problems([{ ...SCREEN, path: '/beheer/accounts' }], [GOOD])).toStrictEqual([
      'accounts: no route at /beheer/accounts',
      'accounts: the screen is also at /admin/accounts',
    ]);
  });
});
