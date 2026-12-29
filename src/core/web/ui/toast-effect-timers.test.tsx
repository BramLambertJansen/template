import { uiTexts } from '../copy/ui.ts';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { StrictMode, useEffect, useRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ToastProvider, useToast } from './toast.tsx';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function EffectToast({ message, error = false }: { readonly message: string; readonly error?: boolean }) {
  const toast = useToast();
  const announced = useRef(false);
  useEffect(() => {
    // The caller adds the same notice only once, even when StrictMode repeats the effect.
    if (announced.current) return;
    announced.current = true;
    if (error) toast.error(message);
    else toast.success(message);
  }, [toast, message, error]);
  return null;
}

function Fixture({
  initialSuccess,
  initialError,
}: {
  readonly initialSuccess: boolean;
  readonly initialError: boolean;
}) {
  const [first, setFirst] = useState(initialSuccess);
  const [second, setSecond] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setFirst(true);
        }}
      >
        eerste melding
      </button>
      <button
        type="button"
        onClick={() => {
          setSecond(true);
        }}
      >
        latere melding
      </button>
      {first && <EffectToast message="First result" />}
      {second && <EffectToast message="Later result" />}
      {initialError && <EffectToast message="Action failed" error />}
    </>
  );
}

function setup({
  strict,
  initialSuccess = false,
  initialError = false,
}: {
  readonly strict: boolean;
  readonly initialSuccess?: boolean;
  readonly initialError?: boolean;
}) {
  const content = (
    <ToastProvider>
      <Fixture initialSuccess={initialSuccess} initialError={initialError} />
    </ToastProvider>
  );
  render(strict ? <StrictMode>{content}</StrictMode> : content);
}

function advance(milliseconds: number) {
  act(() => {
    vi.advanceTimersByTime(milliseconds);
  });
}

function announce(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

describe.each([
  { mode: 'without StrictMode', strict: false },
  { mode: 'with StrictMode', strict: true },
])('toast from an effect $mode', ({ strict }) => {
  test('success on the first mount stays visible for 4999 ms and disappears at 5000 ms', () => {
    setup({ strict, initialSuccess: true });
    expect(screen.getAllByRole('status')).toHaveLength(1);
    advance(4999);
    expect(screen.getByText('First result')).toBeTruthy();
    advance(1);
    expect(screen.queryByText('First result')).toBeNull();
  });

  test('an effect mounted later does not restart the countdown of an earlier effect notice', () => {
    setup({ strict });
    announce('first notice');
    advance(2000);
    announce('later notice');
    advance(2999);
    expect(screen.getByText('First result')).toBeTruthy();
    expect(screen.getByText('Later result')).toBeTruthy();
    advance(1);
    expect(screen.queryByText('First result')).toBeNull();
    expect(screen.getByText('Later result')).toBeTruthy();
    advance(1999);
    expect(screen.getByText('Later result')).toBeTruthy();
    advance(1);
    expect(screen.queryByText('Later result')).toBeNull();
  });

  test('hover and focus keep active time, also for a new effect notice during the pause', () => {
    setup({ strict });
    announce('first notice');
    advance(2000);
    const first = screen.getByRole('status');
    const close = within(first).getByRole('button', { name: uiTexts.close });
    fireEvent.mouseEnter(first);
    fireEvent.focus(close);
    announce('later notice');
    advance(60_000);
    expect(screen.getByText('First result')).toBeTruthy();
    expect(screen.getByText('Later result')).toBeTruthy();
    fireEvent.mouseLeave(first);
    advance(60_000);
    expect(screen.getByText('First result')).toBeTruthy();
    fireEvent.blur(close);
    advance(2999);
    expect(screen.getByText('First result')).toBeTruthy();
    advance(1);
    expect(screen.queryByText('First result')).toBeNull();
    expect(screen.getByText('Later result')).toBeTruthy();
    advance(1999);
    expect(screen.getByText('Later result')).toBeTruthy();
    advance(1);
    expect(screen.queryByText('Later result')).toBeNull();
  });

  test('an error from the first mount effect stays after the success expires until it is explicitly closed', () => {
    setup({ strict, initialError: true });
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    announce('first notice');
    advance(5000);
    expect(screen.queryByText('First result')).toBeNull();
    advance(10 * 60 * 1000);
    const error = screen.getByRole('alert');
    expect(error.textContent).toContain('Action failed');
    fireEvent.click(within(error).getByRole('button', { name: uiTexts.close }));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
