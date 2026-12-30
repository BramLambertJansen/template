import { uiTexts } from '../copy/ui.ts';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { AppShell } from './app-shell.tsx';
import { PageHeader } from './page-header.tsx';
import { SidebarShell } from './sidebar-shell.tsx';
import { ToastProvider, useToast } from './toast.tsx';

// Accessible shell: skip link as the first Tab stop, page title per screen, focus to the h1 after a route
// change.
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function shell(routeKey: string, title: string) {
  return (
    <AppShell nav={[]} userName="Ada Admin" menuItems={[]} routeKey={routeKey}>
      <PageHeader title={title} />
    </AppShell>
  );
}

async function nextFrame() {
  await act(async () => {
    await new Promise((resolve) => requestAnimationFrame(resolve));
  });
}

test('the skip link is the first focusable element and points to main', () => {
  const { container } = render(shell('/', 'Home'));
  const first = container.querySelector('a, button, input, [tabindex]:not([tabindex="-1"])');
  expect(first?.textContent).toBe(uiTexts.skipToContent);
  expect(first?.getAttribute('href')).toBe('#inhoud');
  expect(screen.getByRole('main').id).toBe('inhoud');
});

test('the h1 sets the page title', () => {
  render(shell('/', 'Accounts'));
  expect(document.title).toBe('Accounts');
});

test('after a route change the focus is on the new h1; not on the first screen', async () => {
  const { rerender } = render(shell('/', 'Home'));
  await nextFrame();
  expect(document.activeElement).toBe(document.body);

  rerender(shell('/admin/accounts', 'Accounts'));
  await nextFrame();
  expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Accounts' }));
});

test('an h1 that appears later (lazy component) still gets the focus', async () => {
  const { rerender } = render(shell('/', 'Home'));
  rerender(
    <AppShell nav={[]} userName="Ada Admin" menuItems={[]} routeKey="/b">
      <p>loading</p>
    </AppShell>,
  );
  await nextFrame();
  expect(document.activeElement).toBe(document.body);
  rerender(shell('/b', 'Later'));
  await act(async () => {
    await Promise.resolve();
  });
  expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Later' }));
});

test('a hidden h1 of the old screen (Suspense, display: none) does not get the focus', async () => {
  const { rerender } = render(shell('/', 'Home'));
  rerender(
    <AppShell nav={[]} userName="Ada Admin" menuItems={[]} routeKey="/b">
      <div style={{ display: 'none' }}>
        <PageHeader title="Home" />
      </div>
    </AppShell>,
  );
  await nextFrame();
  expect(document.activeElement).toBe(document.body);
  rerender(shell('/b', 'Later'));
  await act(async () => {
    await Promise.resolve();
  });
  expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Later' }));
});

test('when the focused h1 is replaced (rendered again), the new h1 gets the focus', async () => {
  const { rerender } = render(shell('/', 'Home'));
  rerender(shell('/b', 'Later'));
  await nextFrame();
  expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Later' }));
  rerender(
    <AppShell nav={[]} userName="Ada Admin" menuItems={[]} routeKey="/b">
      <section>
        <PageHeader title="Later" />
      </section>
    </AppShell>,
  );
  await act(async () => {
    await Promise.resolve();
  });
  expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Later' }));
});

function shellWithButton(button: boolean) {
  return (
    <AppShell nav={[]} userName="Ada Admin" menuItems={[]} routeKey="/b">
      <PageHeader title="Later" />
      {button ? <button type="button">Save</button> : null}
    </AppShell>
  );
}

test.each([
  ['Tab', () => fireEvent.keyDown(document.body, { key: 'Tab' })],
  ['a click', () => fireEvent.pointerDown(document.body)],
])('once the user moved on with %s, a lost focus does not jump back to the h1', async (_name, moveOn) => {
  const { rerender } = render(shell('/', 'Home'));
  rerender(shellWithButton(true));
  await nextFrame();
  expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Later' }));

  moveOn();
  screen.getByRole('button', { name: 'Save' }).focus();
  rerender(shellWithButton(false));
  await act(async () => {
    await Promise.resolve();
  });
  expect(document.activeElement).toBe(document.body);
});

test('another key than Tab does not end the wait: a replaced h1 still gets the focus', async () => {
  const { rerender } = render(shell('/', 'Home'));
  rerender(shell('/b', 'Loading'));
  await nextFrame();
  fireEvent.keyDown(document.body, { key: 'Enter' });
  rerender(
    <AppShell nav={[]} userName="Ada Admin" menuItems={[]} routeKey="/b">
      <section>
        <PageHeader title="Later" />
      </section>
    </AppShell>,
  );
  await act(async () => {
    await Promise.resolve();
  });
  expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Later' }));
});

test('Tab while the screen still loads does not cancel the focus on its h1', async () => {
  const { rerender } = render(shell('/', 'Home'));
  rerender(
    <AppShell nav={[]} userName="Ada Admin" menuItems={[]} routeKey="/b">
      <p>loading</p>
    </AppShell>,
  );
  await nextFrame();
  fireEvent.keyDown(document.body, { key: 'Tab' });
  rerender(shell('/b', 'Later'));
  await act(async () => {
    await Promise.resolve();
  });
  expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Later' }));
});

test('without an h1 the focus goes to main after the wait', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    const { rerender } = render(
      <AppShell nav={[]} userName="Ada Admin" menuItems={[]} routeKey="/">
        <p>loading</p>
      </AppShell>,
    );
    rerender(
      <AppShell nav={[]} userName="Ada Admin" menuItems={[]} routeKey="/b">
        <p>loading</p>
      </AppShell>,
    );
    await nextFrame();
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(document.activeElement).toBe(screen.getByRole('main'));
  } finally {
    vi.useRealTimers();
  }
});

test('the skip link moves the focus to main, without a fragment in the URL', () => {
  render(shell('/', 'Home'));
  const before = window.location.href;
  fireEvent.click(screen.getByRole('link', { name: uiTexts.skipToContent }));
  expect(document.activeElement).toBe(screen.getByRole('main'));
  expect(window.location.href).toBe(before);
});

test('an example PageHeader with documentTitle={false} leaves the page title as it is', () => {
  render(
    <AppShell nav={[]} userName="Ada Admin" menuItems={[]} routeKey="/">
      <PageHeader title="Overview page" />
      <PageHeader title="Accounts" documentTitle={false} />
    </AppShell>,
  );
  expect(document.title).toBe('Overview page');
});

// Toasts: ToastProvider renders the notices (spec schillen); a toast called via useToast inside the shell is visible.
function ToastButton() {
  const toast = useToast();
  return (
    <button
      type="button"
      onClick={() => {
        toast.success('Change saved');
      }}
    >
      Save
    </button>
  );
}

test('a toast called through useToast inside the shell is visible', () => {
  render(
    <ToastProvider>
      <AppShell nav={[]} userName="Ada Admin" menuItems={[]} routeKey="/">
        <ToastButton />
      </AppShell>
    </ToastProvider>,
  );
  expect(screen.queryByRole('status')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(screen.getByRole('status').textContent).toContain('Change saved');
});

// Spec schillen (OV-3): AppShell remains as an export and is the same component as SidebarShell; so the tests above
// test the SidebarShell.
test('schillen/AC-1: the export AppShell is the same component as SidebarShell', () => {
  expect(AppShell).toBe(SidebarShell);
});
