import { uiTexts } from '../copy/ui.ts';
import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Button } from './button.tsx';
import { SidebarShell } from './sidebar-shell.tsx';
import * as toastModule from './toast.tsx';
import { TopbarShell } from './topbar-shell.tsx';

// Toast: context without a global store, success polite (status), error
// immediate (alert), close button 'Sluiten', success disappears after 5 s, an error stays until the user closes it
// (WCAG 2.2.1), the timer pauses on hover and focus, at most 3 at a time.
beforeEach(() => {
  vi.useFakeTimers();
});
const { ToastProvider, useToast } = toastModule;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function Trigger() {
  const toast = useToast();
  return (
    <>
      <button
        type="button"
        onClick={() => {
          toast.success('Saved');
        }}
      >
        succes
      </button>
      <button
        type="button"
        onClick={() => {
          toast.error('Saving failed');
        }}
      >
        fout
      </button>
    </>
  );
}

function setup() {
  return render(
    <ToastProvider>
      <Trigger />
    </ToastProvider>,
  );
}

function fire(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

test('useToast outside a ToastProvider throws a clear error', () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  expect(() => render(<Trigger />)).toThrow(/ToastProvider/);
});

test('a success toast shows the text in role=status (implicitly polite)', () => {
  setup();
  fire('success');
  const toast = screen.getByRole('status');
  expect(toast.textContent).toContain('Saved');
  expect(screen.queryByRole('alert')).toBeNull();
});

test('an error toast shows the text in role=alert (implicitly assertive)', () => {
  setup();
  fire('error');
  const toast = screen.getByRole('alert');
  expect(toast.textContent).toContain('Saving failed');
  expect(screen.queryByRole('status')).toBeNull();
});

// NVDA announces a notice twice when a role=status/alert sits inside an aria-live container (the role is itself already
// a live region). The role is therefore only on the card; no container, ancestor or child above or below has aria-live.
test('no aria-live around or in a toast: the role of the card is the only live region (no double announcement)', () => {
  const { container } = setup();
  fire('success');
  fire('error');
  expect(container.querySelectorAll('[aria-live]')).toHaveLength(0);
  expect(screen.getByRole('status').closest('[aria-live]')).toBeNull();
  expect(screen.getByRole('alert').closest('[aria-live]')).toBeNull();
});

test('without a toast there is no notice in the region', () => {
  setup();
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
});

test('every toast has a close button "Close" that removes only that toast', () => {
  setup();
  fire('success');
  fire('error');
  const status = screen.getByRole('status');
  const close = status.querySelector('button');
  expect(close?.getAttribute('aria-label') ?? close?.textContent).toBe(uiTexts.close);
  expect(screen.getAllByRole('button', { name: uiTexts.close })).toHaveLength(2);

  fireEvent.click(screen.getAllByRole('button', { name: uiTexts.close })[0] ?? status);
  expect(screen.queryByText('Saved')).toBeNull();
  expect(screen.getByText('Saving failed')).toBeTruthy();
});

test('a success toast disappears after 5 s, not earlier', () => {
  setup();
  fire('success');
  act(() => {
    vi.advanceTimersByTime(4999);
  });
  expect(screen.getByText('Saved')).toBeTruthy();
  act(() => {
    vi.advanceTimersByTime(1);
  });
  expect(screen.queryByText('Saved')).toBeNull();
});

test('an error toast does not disappear by itself: it stays until the user closes it', () => {
  setup();
  fire('error');
  act(() => {
    vi.advanceTimersByTime(10 * 60 * 1000);
  });
  expect(screen.getByText('Saving failed')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: uiTexts.close }));
  expect(screen.queryByText('Saving failed')).toBeNull();
});

test('a success toast pauses while the mouse is over it and then continues with the rest of the time', () => {
  setup();
  fire('success');
  act(() => {
    vi.advanceTimersByTime(3000);
  });
  const toast = screen.getByRole('status');
  fireEvent.mouseEnter(toast);
  act(() => {
    vi.advanceTimersByTime(60_000);
  });
  expect(screen.getByText('Saved')).toBeTruthy();

  fireEvent.mouseLeave(toast);
  act(() => {
    vi.advanceTimersByTime(1999);
  });
  expect(screen.getByText('Saved')).toBeTruthy();
  act(() => {
    vi.advanceTimersByTime(1);
  });
  expect(screen.queryByText('Saved')).toBeNull();
});

test('a success toast pauses while there is focus in it and then continues', () => {
  setup();
  fire('success');
  act(() => {
    vi.advanceTimersByTime(4000);
  });
  const close = screen.getByRole('button', { name: uiTexts.close });
  fireEvent.focus(close);
  act(() => {
    vi.advanceTimersByTime(60_000);
  });
  expect(screen.getByText('Saved')).toBeTruthy();

  fireEvent.blur(close);
  act(() => {
    vi.advanceTimersByTime(999);
  });
  expect(screen.getByText('Saved')).toBeTruthy();
  act(() => {
    vi.advanceTimersByTime(1);
  });
  expect(screen.queryByText('Saved')).toBeNull();
});

test('pause by hover and focus: only when both are gone does the time continue', () => {
  setup();
  fire('success');
  const toast = screen.getByRole('status');
  const close = screen.getByRole('button', { name: uiTexts.close });
  fireEvent.mouseEnter(toast);
  fireEvent.focus(close);
  fireEvent.mouseLeave(toast);
  act(() => {
    vi.advanceTimersByTime(60_000);
  });
  expect(screen.getByText('Saved')).toBeTruthy();

  fireEvent.blur(close);
  act(() => {
    vi.advanceTimersByTime(5000);
  });
  expect(screen.queryByText('Saved')).toBeNull();
});

test('a toast that closes during the pause does not hold up the other toasts', () => {
  setup();
  fire('success');
  fire('error');
  const [closeSuccess] = screen.getAllByRole('button', { name: uiTexts.close });
  if (closeSuccess === undefined) throw new Error('close button is missing');
  fireEvent.focus(closeSuccess);
  fireEvent.click(closeSuccess);
  expect(screen.queryByText('Saved')).toBeNull();

  fire('success');
  act(() => {
    vi.advanceTimersByTime(5000);
  });
  expect(screen.queryByText('Saved')).toBeNull();
});

test('a toast dropped by the maximum while the mouse is on it does not hold up the timers', () => {
  setup();
  fire('success');
  fireEvent.mouseEnter(screen.getByRole('status'));
  fire('error');
  fire('error');
  fire('error');
  expect(screen.queryByRole('status')).toBeNull();

  fire('success');
  act(() => {
    vi.advanceTimersByTime(5000);
  });
  expect(screen.queryByRole('status')).toBeNull();
});

test('focus that stays inside the same toast does not release the pause', () => {
  setup();
  fire('success');
  const toast = screen.getByRole('status');
  const close = screen.getByRole('button', { name: uiTexts.close });
  fireEvent.focus(close);
  fireEvent.blur(close, { relatedTarget: toast });
  act(() => {
    vi.advanceTimersByTime(60_000);
  });
  expect(screen.getByText('Saved')).toBeTruthy();

  fireEvent.blur(close, { relatedTarget: null });
  act(() => {
    vi.advanceTimersByTime(5000);
  });
  expect(screen.queryByText('Saved')).toBeNull();
});

test('a new success toast during a pause starts only when the pause ends', () => {
  setup();
  fire('success');
  const toast = screen.getByRole('status');
  fireEvent.mouseEnter(toast);
  fire('success');
  act(() => {
    vi.advanceTimersByTime(60_000);
  });
  expect(screen.getAllByText('Saved')).toHaveLength(2);

  fireEvent.mouseLeave(toast);
  act(() => {
    vi.advanceTimersByTime(5000);
  });
  expect(screen.queryByText('Saved')).toBeNull();
});

test('several toasts stack', () => {
  setup();
  fire('success');
  fire('error');
  expect(screen.getByText('Saved')).toBeTruthy();
  expect(screen.getByText('Saving failed')).toBeTruthy();
});

function Burst() {
  const toast = useToast();
  return (
    <button
      type="button"
      onClick={() => {
        toast.success('one');
        toast.success('two');
        toast.error('three');
        toast.success('four');
      }}
    >
      burst
    </button>
  );
}

test('at most 3 toasts at a time: the oldest is dropped', () => {
  render(
    <ToastProvider>
      <Burst />
    </ToastProvider>,
  );
  fire('burst');
  expect(screen.queryByText('one')).toBeNull();
  expect(screen.getByText('two')).toBeTruthy();
  expect(screen.getByText('three')).toBeTruthy();
  expect(screen.getByText('four')).toBeTruthy();
  expect(screen.getAllByRole('button', { name: uiTexts.close })).toHaveLength(3);
});

// One place for notices (spec schillen): ToastProvider renders the notices, not the shell; a notice survives a shell
// switch.
const shellNav = [{ label: 'Home', href: '/', permission: 'app.use' }];

function ShellSwitcher() {
  const [topbar, setTopbar] = useState(false);
  const toast = useToast();
  const content = (
    <>
      <h1>Scherm</h1>
      <Button
        onClick={() => {
          toast.success('Saved');
        }}
      >
        Opslaan
      </Button>
      <Button
        onClick={() => {
          setTopbar(true);
        }}
      >
        Wissel
      </Button>
    </>
  );
  return topbar ? (
    <TopbarShell nav={shellNav} userName="Ada Admin" menuItems={[]}>
      {content}
    </TopbarShell>
  ) : (
    <SidebarShell nav={shellNav} userName="Ada Admin" menuItems={[]}>
      {content}
    </SidebarShell>
  );
}

test('schillen/AC-15: a toast survives the change from SidebarShell to TopbarShell; exactly one [data-toaster]', () => {
  const router = createRouter({
    routeTree: createRootRoute(),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  const { container } = render(
    <ToastProvider>
      <RouterContextProvider router={router}>
        <ShellSwitcher />
      </RouterContextProvider>
    </ToastProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(screen.getByRole('status').textContent).toContain('Saved');
  expect(container.querySelectorAll('[data-toaster]')).toHaveLength(1);

  fireEvent.click(screen.getByRole('button', { name: 'Switch' }));
  expect(screen.getByRole('navigation', { name: uiTexts.mainNavigation })).toBeTruthy();
  expect(screen.getByRole('status').textContent).toContain('Saved');
  expect(container.querySelectorAll('[data-toaster]')).toHaveLength(1);
});

test('schillen/AC-15: Toaster is not an export of src/core/web/ui/toast.tsx', () => {
  expect(Object.keys(toastModule)).not.toContain('Toaster');
  expect(Object.keys(toastModule)).toContain('ToastProvider');
});
