import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { uiTexts } from '../copy/ui.ts';
import { ToastProvider, useToast } from './toast.tsx';

// Spec loading-and-messages: one clock, and the line that shows what is left of it. The line is the element with
// data-toast-line inside a message; it holds --toast-left. Vitest's fake timers also drive requestAnimationFrame.
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const TOTAL = 5000;
// One frame (16 ms) as a part of the whole time, with a margin for rounding.
const FRAME = 16 / TOTAL + 0.0002;

function Triggers() {
  const toast = useToast();
  return (
    <>
      {['One', 'Two', 'Three'].map((name) => (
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
    </>
  );
}

const setup = () =>
  render(
    <ToastProvider>
      <Triggers />
    </ToastProvider>,
  );

const add = (name: string) => {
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

function line(text: string): HTMLElement {
  const found = message(text).querySelectorAll<HTMLElement>('[data-toast-line]');
  expect(found).toHaveLength(1);
  const [only] = found;
  if (only === undefined) throw new Error('no line');
  return only;
}

function left(text: string): number {
  const value = line(text).style.getPropertyValue('--toast-left');
  expect(value).not.toBe('');
  return Number(value);
}

// Counts the frames that are asked for, and which of them still wait.
function watchFrames() {
  const request = globalThis.requestAnimationFrame.bind(globalThis);
  const cancel = globalThis.cancelAnimationFrame.bind(globalThis);
  const waiting = new Set<number>();
  const seen = { asked: 0, waiting };
  vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((callback) => {
    seen.asked += 1;
    const id = request((time) => {
      waiting.delete(id);
      callback(time);
    });
    waiting.add(id);
    return id;
  });
  vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation((id) => {
    waiting.delete(id);
    cancel(id);
  });
  return seen;
}

describe('loading-and-messages: the clock and the line', () => {
  test('loading-and-messages/AC-28: --toast-left is 1 at the start, 0.4 after 3000 ms and almost 0 at the end', () => {
    setup();
    add('one');

    expect(line('One').getAttribute('aria-hidden') ?? line('One').closest('[aria-hidden]')).not.toBeNull();
    expect(left('One')).toBe(1);
    advance(3000);
    expect(Math.abs(left('One') - 0.4)).toBeLessThanOrEqual(FRAME);
    advance(1999);
    expect(left('One')).toBeLessThanOrEqual(FRAME);
    advance(1);
    expect(screen.queryByText('One')).toBeNull();
  });

  test('loading-and-messages/AC-29: ten pauses, by hover and by focus, stand still at what is left', () => {
    setup();
    add('one');
    let running = 0;
    for (const [index, spent] of [137, 41, 803, 9, 555, 301, 77, 1200, 13, 444].entries()) {
      advance(spent);
      running += spent;
      const card = message('One');
      const close = within(card).getByRole('button', { name: uiTexts.close });
      const byHover = index % 2 === 0;
      if (byHover) fireEvent.mouseEnter(card);
      else fireEvent.focus(close);
      const expected = (TOTAL - running) / TOTAL;
      expect(left('One'), `pause ${String(index)}`).toBeCloseTo(expected, 4);
      advance(700 + index * 311);
      expect(left('One'), `pause ${String(index)}, later`).toBeCloseTo(expected, 4);
      if (byHover) fireEvent.mouseLeave(card);
      else fireEvent.blur(close);
    }
    advance(TOTAL - running - 1);
    expect(screen.queryByText('One')).not.toBeNull();
    advance(1);
    expect(screen.queryByText('One')).toBeNull();
  });

  test('loading-and-messages/AC-30: pointing at one stops both lines; a new message stays full until the pause ends', () => {
    setup();
    add('one');
    advance(1000);
    add('two');
    advance(1000);
    fireEvent.mouseEnter(message('One'));
    const [first, second] = [left('One'), left('Two')];
    expect(first).toBeCloseTo(0.6, 4);
    expect(second).toBeCloseTo(0.8, 4);
    add('three');
    advance(2000);
    expect(left('One')).toBe(first);
    expect(left('Two')).toBe(second);
    expect(left('Three')).toBe(1);
    fireEvent.mouseLeave(message('One'));
    advance(1000);
    expect(Math.abs(left('Three') - 0.8)).toBeLessThanOrEqual(FRAME);
    expect(Math.abs(left('One') - 0.4)).toBeLessThanOrEqual(FRAME);
  });

  test('loading-and-messages/AC-31: without frames the message still leaves, and the first frame back sets the line', () => {
    // The frames that are asked for and never drawn, until this test draws them.
    const queued = new Map<number, FrameRequestCallback>();
    let ids = 0;
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((callback) => {
      ids += 1;
      queued.set(ids, callback);
      return ids;
    });
    vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation((id) => {
      queued.delete(id);
    });
    setup();
    add('one');
    advance(4999);
    expect(screen.queryByText('One')).not.toBeNull();
    advance(1);
    expect(screen.queryByText('One')).toBeNull();

    add('two');
    advance(3000);
    expect(queued.size).toBeGreaterThan(0);
    act(() => {
      const drawn = [...queued.values()];
      queued.clear();
      for (const callback of drawn) callback(performance.now());
    });
    expect(left('Two')).toBeCloseTo(0.4, 4);
  });

  test('loading-and-messages/AC-32: frames only while a countdown runs', () => {
    const frames = watchFrames();
    const quiet = (what: string) => {
      const before = frames.asked;
      advance(200);
      expect(frames.asked - before, `asked ${what}`).toBe(0);
      expect(frames.waiting.size, `waiting ${what}`).toBe(0);
    };
    const { unmount } = setup();

    add('fail');
    advance(20);
    quiet('with only an error message');

    add('one');
    advance(100);
    expect(frames.asked).toBeGreaterThan(3);
    expect(frames.waiting.size).toBe(1);
    fireEvent.mouseEnter(message('One'));
    advance(20);
    quiet('during a pause');

    const before = frames.asked;
    fireEvent.mouseLeave(message('One'));
    advance(100);
    expect(frames.asked).toBeGreaterThan(before + 3);
    advance(TOTAL);
    expect(screen.queryByText('One')).toBeNull();
    quiet('after the last success message has left');

    add('two');
    advance(100);
    expect(frames.waiting.size).toBe(1);
    unmount();
    advance(20);
    quiet('after the provider is gone');
  });

  test('loading-and-messages/AC-33: an error message has no line and is still there after ten minutes', () => {
    setup();
    add('fail');

    expect(message('Failed').querySelector('[data-toast-line]')).toBeNull();
    advance(10 * 60 * 1000);
    expect(message('Failed').isConnected).toBe(true);
    expect(message('Failed').querySelector('[data-toast-line]')).toBeNull();
  });
});
