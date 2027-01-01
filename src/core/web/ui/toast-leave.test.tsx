import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { uiTexts } from '../copy/ui.ts';
import { ToastProvider, useToast } from './toast.tsx';

// Spec loading-and-messages: leaving. jsdom has no getAnimations: a stand-in reports one animation on the element that
// leaves, whose events and `finished` never come.
const original = Object.getOwnPropertyDescriptor(Element.prototype, 'getAnimations');

function animations(endTime: number | null): void {
  Object.defineProperty(Element.prototype, 'getAnimations', {
    configurable: true,
    value(this: Element) {
      if (endTime === null || !this.hasAttribute('data-leaving')) return [];
      const animation = {
        playState: 'running',
        effect: { getComputedTiming: () => ({ endTime }) },
        finished: new Promise(() => undefined),
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      };
      return [animation];
    },
  });
}

function restore(): void {
  if (original === undefined) Reflect.deleteProperty(Element.prototype, 'getAnimations');
  else Object.defineProperty(Element.prototype, 'getAnimations', original);
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  restore();
});

function Triggers() {
  const toast = useToast();
  return (
    <>
      {['One', 'Two', 'Three', 'Four'].map((name) => (
        <button
          key={name}
          type="button"
          onClick={() => {
            toast.success(name);
          }}
        >
          {name.toLowerCase()}
        </button>
      ))}
      <button
        type="button"
        onClick={() => {
          toast.error('Failed');
        }}
      >
        fail
      </button>
      <button
        type="button"
        onClick={() => {
          toast.clear();
        }}
      >
        clear
      </button>
    </>
  );
}

const setup = () =>
  render(
    <ToastProvider>
      <Triggers />
    </ToastProvider>,
  );

const press = (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }));
};
const advance = (milliseconds: number) => {
  act(() => {
    vi.advanceTimersByTime(milliseconds);
  });
};

function message(text: string): HTMLElement {
  const found = screen.getByText(text).closest<HTMLElement>('[role="status"], [role="alert"]');
  if (found === null) throw new Error(`no message ${text}`);
  return found;
}

const closeButton = (text: string) => within(message(text)).getByRole('button', { name: uiTexts.close, hidden: true });
const close = (text: string) => {
  fireEvent.click(closeButton(text));
};
const shown = (text: string) => screen.queryByText(text) !== null;

describe('loading-and-messages: a message that leaves', () => {
  test('loading-and-messages/AC-44: gone after the length of the running animation, without any animation event', () => {
    animations(200);
    setup();
    press('fail');
    close('Failed');

    expect(shown('Failed')).toBe(true);
    expect(message('Failed').hasAttribute('data-leaving')).toBe(true);
    advance(199);
    expect(shown('Failed')).toBe(true);
    advance(1);
    expect(shown('Failed')).toBe(false);
  });

  test.each([
    ['no getAnimations', () => Reflect.deleteProperty(Element.prototype, 'getAnimations')],
    [
      'no running animation',
      () => {
        animations(null);
      },
    ],
    [
      'an animation of 0 ms',
      () => {
        animations(0);
      },
    ],
  ])('loading-and-messages/AC-45: with %s the message is gone at once, without a timer', (_, prepare) => {
    prepare();
    setup();
    press('fail');
    close('Failed');

    expect(screen.queryByText('Failed')).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  test('loading-and-messages/AC-46: a leaving message is inert and pauses no countdown', () => {
    animations(60_000);
    setup();
    press('one');
    press('two');
    const leaving = message('One');
    fireEvent.mouseEnter(leaving);
    fireEvent.focus(closeButton('One'));
    close('One');

    expect(leaving.hasAttribute('inert')).toBe(true);
    expect(leaving.hasAttribute('data-leaving')).toBe(true);
    expect(message('Two').hasAttribute('inert')).toBe(false);
    // Neither the pause it held, nor a new one on it, stops the other.
    fireEvent.mouseEnter(leaving);
    advance(5000);
    expect(message('Two').hasAttribute('data-leaving')).toBe(true);
  });

  test('loading-and-messages/AC-46: a leaving message does not count for the maximum', () => {
    animations(60_000);
    setup();
    for (const name of ['one', 'two', 'three']) press(name);
    close('One');
    press('four');

    expect(shown('One')).toBe(true);
    expect(message('One').hasAttribute('data-leaving')).toBe(true);
    for (const text of ['Two', 'Three', 'Four']) expect(message(text).hasAttribute('data-leaving')).toBe(false);
  });

  test('loading-and-messages/AC-47: clear() removes everything at once and leaves no timer', () => {
    animations(60_000);
    setup();
    for (const name of ['one', 'two', 'fail']) press(name);
    close('One');
    expect(shown('One')).toBe(true);
    expect(message('One').hasAttribute('data-leaving')).toBe(true);
    press('clear');

    for (const text of ['One', 'Two', 'Failed']) expect(shown(text)).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  test('loading-and-messages/AC-48: after the provider is unmounted no timer is left', () => {
    animations(60_000);
    const { unmount } = setup();
    press('fail');
    press('one');
    close('Failed');
    expect(shown('Failed')).toBe(true);
    expect(message('Failed').hasAttribute('data-leaving')).toBe(true);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    unmount();

    expect(vi.getTimerCount()).toBe(0);
  });
});
