import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from '@tanstack/react-router';
import { act, cleanup, render, screen } from '@testing-library/react';
import { StrictMode, type ReactNode } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { CenteredCard } from './centered-card.tsx';
import { PageHeader } from './page-header.tsx';
import type { BuildInfo } from '../lib/api-client.ts';
import { ShellFrame, ShellSessionProvider } from './shell-frame.tsx';
import { SidebarShell } from './sidebar-shell.tsx';
import type { NavItem } from './sidebar.tsx';
import { OfflineNotice } from './offline-notice.tsx';
import { shellContract, shellContractCases } from './testing.tsx';
import { TopbarShell } from './topbar-shell.tsx';

const nav: NavItem<string>[] = [
  { label: 'Home', href: '/', permission: 'app.use' },
  { label: 'Accounts', href: '/accounts', permission: 'app.use' },
  { label: 'Settings page', href: '/instellingen', permission: 'app.use' },
];
const props = { nav, userName: 'Ada Admin', menuItems: [] };

// The contract test passes on both shells, also without nav items (then no nav, menu button or sheet).
describe('schillen/AC-5: shellContract on both shells', () => {
  shellContract(SidebarShell, { props });
  shellContract(TopbarShell, { props });
  shellContract(SidebarShell, { props: { ...props, nav: [] } });
  shellContract(TopbarShell, { props: { ...props, nav: [] } });
});

// schillen/AC-16: focus on the mount of a shell, with ShellSessionProvider under StrictMode.
afterEach(cleanup);

const nextFrame = async () => {
  await act(async () => {
    await new Promise((resolve) => requestAnimationFrame(resolve));
  });
};

// One router per test, so a rerender keeps the same router.
function appWithRouter() {
  const router = createRouter({
    routeTree: createRootRoute(),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  return (node: ReactNode, session = true) => {
    const tree = <RouterContextProvider router={router}>{node}</RouterContextProvider>;
    return <StrictMode>{session ? <ShellSessionProvider>{tree}</ShellSessionProvider> : tree}</StrictMode>;
  };
}

const sidebar = (title: string, children?: ReactNode) => (
  <SidebarShell {...props} routeKey="/">
    <PageHeader title={title} />
    {children}
  </SidebarShell>
);
const topbar = (title: string) => (
  <TopbarShell {...props} routeKey="/">
    <PageHeader title={title} />
  </TopbarShell>
);
const login = <CenteredCard title="Sign in here">form</CenteredCard>;

async function settle() {
  await nextFrame();
  await nextFrame();
}

describe('schillen/AC-16: focus on the mount of a shell', () => {
  test('schillen/AC-16: the shell mounts in a later commit than the provider (async guard): focus stays on body', async () => {
    const wrap = appWithRouter();
    const { rerender } = render(wrap(null));
    await settle();
    rerender(wrap(sidebar('Dashboard')));
    await settle();
    expect(document.activeElement).toBe(document.body);
  });

  test('schillen/AC-16: with a CenteredCard as child in the same commit the focus stays on body', async () => {
    const wrap = appWithRouter();
    const { rerender } = render(wrap(null));
    await settle();
    rerender(wrap(sidebar('Dashboard', <CenteredCard title="Email address confirmed">done</CenteredCard>)));
    await settle();
    expect(document.activeElement).toBe(document.body);
  });

  test('schillen/AC-16: first a CenteredCard, then a shell: focus on the h1', async () => {
    const wrap = appWithRouter();
    const { rerender } = render(wrap(login));
    await settle();
    rerender(wrap(sidebar('Dashboard')));
    await settle();
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Dashboard' }));
  });

  test('schillen/AC-16: a shell that replaces another one: focus on the h1', async () => {
    const wrap = appWithRouter();
    const { rerender } = render(wrap(sidebar('Management')));
    await settle();
    expect(document.activeElement).toBe(document.body);
    rerender(wrap(topbar('Portal')));
    await settle();
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Portal' }));
  });

  test('schillen/AC-16: without a provider no focus on the mount, but on a change of routeKey there is', async () => {
    const wrap = appWithRouter();
    const { rerender } = render(wrap(login, false));
    await settle();
    rerender(wrap(sidebar('Dashboard'), false));
    await settle();
    expect(document.activeElement).toBe(document.body);
    rerender(
      wrap(
        <SidebarShell {...props} routeKey="/accounts">
          <PageHeader title="Accounts" />
        </SidebarShell>,
        false,
      ),
    );
    await settle();
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Accounts' }));
  });
});

// schillen/AC-10: a custom shell on ShellFrame passes; a shell without a skip link, with a second main or with its own
// OfflineNotice fails on the matching case of the contract test.
interface FixtureProps {
  readonly label: string;
  readonly routeKey?: string | undefined;
  // Spec release-versie: a shell passes buildInfo on to ShellFrame.
  readonly buildInfo?: BuildInfo | undefined;
  readonly children: ReactNode;
}

const fixtureHeader = (label: string, extra?: ReactNode) => (
  <header className="print:hidden">
    <span>{label}</span>
    {extra}
  </header>
);

function OwnShell({ label, routeKey, buildInfo, children }: FixtureProps) {
  return (
    <ShellFrame
      className="flex flex-col"
      routeKey={routeKey}
      buildInfo={buildInfo}
      header={fixtureHeader(label)}
      nav={null}
    >
      {children}
    </ShellFrame>
  );
}

// Spec release-versie: does not pass buildInfo on to ShellFrame.
function ShellWithoutBuildInfo({ label, routeKey, children }: FixtureProps) {
  return (
    <ShellFrame className="flex flex-col" routeKey={routeKey} header={fixtureHeader(label)} nav={null}>
      {children}
    </ShellFrame>
  );
}

function ShellWithoutSkipLink({ label, children }: FixtureProps) {
  return (
    <div>
      {fixtureHeader(label)}
      <main tabIndex={-1}>{children}</main>
    </div>
  );
}

function ShellWithSecondMain({ label, routeKey, children }: FixtureProps) {
  return (
    <ShellFrame className="flex flex-col" routeKey={routeKey} header={fixtureHeader(label)} nav={null}>
      <main>{children}</main>
    </ShellFrame>
  );
}

function ShellWithOwnOfflineNotice({ label, routeKey, children }: FixtureProps) {
  return (
    <ShellFrame
      className="flex flex-col"
      routeKey={routeKey}
      header={fixtureHeader(label, <OfflineNotice />)}
      nav={null}
    >
      {children}
    </ShellFrame>
  );
}

const fixtureProps = { props: { label: 'Own shell' } };

// Runs every case and returns the names of the cases that fail.
async function failingCases(cases: ReturnType<typeof shellContractCases>): Promise<string[]> {
  const failed: string[] = [];
  for (const testCase of cases) {
    try {
      await testCase.run();
    } catch {
      failed.push(testCase.name);
    } finally {
      cleanup();
      vi.restoreAllMocks();
    }
  }
  return failed;
}

async function expectCaseToFail(cases: ReturnType<typeof shellContractCases>, fragment: string) {
  const testCase = cases.find((candidate) => candidate.name.includes(fragment));
  expect(testCase, `case with "${fragment}" is missing`).toBeDefined();
  await expect(testCase?.run()).rejects.toThrow();
  cleanup();
  vi.restoreAllMocks();
}

describe('schillen/AC-10: shellContract on an own shell', () => {
  // The suite itself registers the cases as tests: a shell on ShellFrame passes all of them.
  shellContract(OwnShell, fixtureProps);

  test('schillen/AC-10: shellContractCases gives structure and focus cases and an own shell passes all of them', async () => {
    const cases = shellContractCases(OwnShell, fixtureProps);
    expect(cases.length).toBeGreaterThanOrEqual(7);
    expect(cases.map((testCase) => testCase.name)).toContain('OfflineNotice is there exactly once');
    expect(await failingCases(cases)).toStrictEqual([]);
  });

  test('schillen/AC-10: a shell without a skip link makes the skip link case fail', async () => {
    const cases = shellContractCases(ShellWithoutSkipLink, fixtureProps);
    await expectCaseToFail(cases, 'the skip link is the first Tab stop');
  });

  test('schillen/AC-10: a shell with a second main makes the main case fail', async () => {
    const cases = shellContractCases(ShellWithSecondMain, fixtureProps);
    await expectCaseToFail(cases, 'exactly one main');
  });

  test('schillen/AC-10: a shell with its own OfflineNotice makes the OfflineNotice case fail', async () => {
    const cases = shellContractCases(ShellWithOwnOfflineNotice, fixtureProps);
    await expectCaseToFail(cases, 'OfflineNotice is there exactly once');
  });

  test('release-versie/AC-11: a shell that does not pass buildInfo on makes the footer case fail', async () => {
    const cases = shellContractCases(ShellWithoutBuildInfo, fixtureProps);
    await expectCaseToFail(cases, 'with buildInfo the footer is there');
  });
});
