import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { uiTexts } from '../copy/ui.ts';
import { ToastProvider, useToast } from './toast.tsx';

// Spec loading-and-messages: an error never makes room for a success, and the focus after a push-out.
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const SUCCESSES = ['S1', 'S2', 'S3'];
const ERRORS = ['E1', 'E2', 'E3', 'E4'];

function Triggers() {
  const toast = useToast();
  return (
    <>
      <button type="button">origin</button>
      {[...SUCCESSES, ...ERRORS].map((name) => (
        <button
          key={name}
          type="button"
          onClick={() => {
            if (name.startsWith('E')) toast.error(name);
            else toast.success(name);
          }}
        >
          {`add ${name}`}
        </button>
      ))}
    </>
  );
}

const setup = () =>
  render(
    <ToastProvider>
      <Triggers />
    </ToastProvider>,
  );

const add = (...names: string[]) => {
  for (const name of names) fireEvent.click(screen.getByRole('button', { name: `add ${name}` }));
};

// Every message that is there, leaving ones too, in one fixed order.
const shown = () =>
  [...document.querySelectorAll('[data-toaster] [role="status"], [data-toaster] [role="alert"]')]
    .map((card) => card.textContent)
    .sort();

const closeButton = (text: string) => {
  const card = screen.getByText(text).closest<HTMLElement>('[role="status"], [role="alert"]');
  if (card === null) throw new Error(`no message ${text}`);
  return within(card).getByRole('button', { name: uiTexts.close });
};

describe('loading-and-messages: the maximum', () => {
  test('loading-and-messages/AC-51: a fourth message pushes out the first success, not the error', () => {
    setup();
    add('E1', 'S1', 'S2', 'S3');

    expect(shown()).toStrictEqual(['E1', 'S2', 'S3']);
  });

  test('loading-and-messages/AC-52: a success comes beside three errors, and a second one replaces only it', () => {
    setup();
    add('E1', 'E2', 'E3', 'S1');
    expect(shown()).toStrictEqual(['E1', 'E2', 'E3', 'S1']);

    add('S2');
    expect(shown()).toStrictEqual(['E1', 'E2', 'E3', 'S2']);
  });

  test('loading-and-messages/AC-53: a fourth error pushes out only the oldest error', () => {
    setup();
    add('E1', 'E2', 'E3', 'E4');

    expect(shown()).toStrictEqual(['E2', 'E3', 'E4']);
  });

  test('loading-and-messages/AC-53: with a success beside the three errors, that one goes too', () => {
    setup();
    add('E1', 'E2', 'E3', 'S1');
    expect(shown()).toStrictEqual(['E1', 'E2', 'E3', 'S1']);
    add('E4');

    expect(shown()).toStrictEqual(['E2', 'E3', 'E4']);
  });

  test.each([
    { tone: 'a success', first: ['S1', 'S2', 'S3'], focused: 'S1', next: 'E1' },
    { tone: 'an error', first: ['E1', 'E2', 'E3'], focused: 'E1', next: 'E4' },
  ])(
    'loading-and-messages/AC-56: when $tone with the focus is pushed out, the focus goes back to where it came from',
    ({ first, focused, next }) => {
      setup();
      add(...first);
      const origin = screen.getByRole('button', { name: 'origin' });
      act(() => {
        origin.focus();
      });
      act(() => {
        closeButton(focused).focus();
      });
      expect(document.activeElement).toBe(closeButton(focused));
      add(next);

      expect(screen.queryByText(focused)).toBeNull();
      expect(document.activeElement).toBe(origin);
    },
  );
});

// Focuses the button of the page and then the close button of the message.
function enterMessage(name = 'E1') {
  setup();
  add(name);
  const origin = screen.getByRole('button', { name: 'origin' });
  act(() => {
    origin.focus();
  });
  act(() => {
    closeButton(name).focus();
  });
  return origin;
}

describe('loading-and-messages: the focus and another window', () => {
  // The browser sends blur and later focus, both without a related element; the button stays the active element.
  test('loading-and-messages/AC-54: after a switch to another window and back, closing with the keyboard still goes back', () => {
    const origin = enterMessage();
    fireEvent.blur(closeButton('E1'));
    fireEvent.focus(closeButton('E1'));
    fireEvent.click(closeButton('E1'));

    expect(document.activeElement).toBe(origin);
  });

  test('loading-and-messages/AC-56: a push-out while another window has the focus still goes back', () => {
    const origin = enterMessage();
    fireEvent.blur(closeButton('E1'));
    add('E2', 'E3', 'E4');

    expect(screen.queryByText('E1')).toBeNull();
    expect(document.activeElement).toBe(origin);
  });

  test('loading-and-messages/AC-56: a success whose time ends while another window has the focus is no push-out', () => {
    const origin = enterMessage('S1');
    const back = vi.spyOn(origin, 'focus');
    fireEvent.blur(closeButton('S1'));
    act(() => {
      vi.advanceTimersByTime(5000);
    });

    expect(screen.queryByText('S1')).toBeNull();
    expect(back).not.toHaveBeenCalled();
  });

  test('loading-and-messages/AC-56: a push-out takes the focus from no other element', () => {
    enterMessage();
    fireEvent.blur(closeButton('E1'));
    const elsewhere = screen.getByRole('button', { name: 'add S1' });
    // The page moves the focus in the background: a window without the focus gets no events for it.
    const stop = (event: Event) => {
      event.stopImmediatePropagation();
    };
    window.addEventListener('focusout', stop, { capture: true });
    act(() => {
      elsewhere.focus();
    });
    window.removeEventListener('focusout', stop, { capture: true });
    add('E2', 'E3', 'E4');

    expect(document.activeElement).toBe(elsewhere);
  });

  test('loading-and-messages/AC-55: a click by a helper program, without the focus on the button, moves no focus', () => {
    enterMessage();
    const elsewhere = screen.getByRole('button', { name: 'add S1' });
    act(() => {
      elsewhere.focus();
    });
    fireEvent.click(closeButton('E1'));

    expect(document.activeElement).toBe(elsewhere);
  });
});
