import { uiTexts } from '../copy/ui.ts';
import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from '@tanstack/react-router';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import type { BuildInfo } from '../lib/api-client.ts';
import { ShellFrame, type ShellProps } from './shell-frame.tsx';
import { SidebarShell } from './sidebar-shell.tsx';
import { TopbarShell } from './topbar-shell.tsx';

// Spec release-versie, addendum: version and build at the bottom of every shell.

afterEach(cleanup);

const SHA = '0123456789abcdef0123456789abcdef01234567';

function withRouter(node: React.ReactNode) {
  const router = createRouter({
    routeTree: createRootRoute(),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  return render(<RouterContextProvider router={router}>{node}</RouterContextProvider>);
}

function frame(buildInfo?: BuildInfo) {
  return withRouter(
    <ShellFrame header={null} nav={null} buildInfo={buildInfo}>
      <h1>Content</h1>
    </ShellFrame>,
  );
}

describe('release-versie/AC-11: footer with version and build in ShellFrame', () => {
  test('release-versie/AC-11: version and the first 7 characters of the build in a contentinfo', () => {
    frame({ version: '0.2.0', build: SHA });
    const footer = screen.getByRole('contentinfo');
    expect(footer.textContent).toBe(uiTexts.buildInfo('0.2.0', '0123456'));
  });

  test('release-versie/AC-11: without build only the version, without the word build', () => {
    frame({ version: '0.2.0' });
    const footer = screen.getByRole('contentinfo');
    // Exactly equal: so no build and no separator.
    expect(footer.textContent).toBe(uiTexts.buildInfo('0.2.0', undefined));
  });

  test('release-versie/AC-11: without buildInfo no contentinfo', () => {
    frame();
    expect(screen.queryByRole('contentinfo')).toBeNull();
  });

  test('release-versie/AC-11: the footer is outside main and is hidden when printing', () => {
    frame({ version: '0.2.0' });
    const footer = screen.getByRole('contentinfo');
    expect(screen.getByRole('main').contains(footer)).toBe(false);
    expect(footer.className).toContain('print:hidden');
  });
});

const props: Omit<ShellProps, 'children'> = { nav: [], userName: 'Ada Admin', menuItems: [] };

describe.each([
  ['SidebarShell', SidebarShell],
  ['TopbarShell', TopbarShell],
] as const)('release-versie/AC-11: %s passes buildInfo on', (_naam, Shell) => {
  test('release-versie/AC-11: with buildInfo the footer, without it no footer', () => {
    const { unmount } = withRouter(
      <Shell {...props} buildInfo={{ version: '0.2.0', build: 'abc1234' }}>
        <h1>Content</h1>
      </Shell>,
    );
    expect(screen.getByRole('contentinfo').textContent).toBe(uiTexts.buildInfo('0.2.0', 'abc1234'));
    unmount();
    withRouter(
      <Shell {...props}>
        <h1>Content</h1>
      </Shell>,
    );
    expect(screen.queryByRole('contentinfo')).toBeNull();
  });
});
