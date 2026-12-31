import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import { cents } from '#core/shared/money.ts';
import { format } from '#core/web/lib/format.ts';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { revenueChange } from './trial-screen-state.ts';
import { TrialScreen } from './trial-screen.tsx';

// jsdom does not know showModal and close of a dialog; the stubs only open and close it (e2e tests focus in a browser).
const originals = ['showModal', 'close'].map(
  (name) => [name, Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, name)] as const,
);
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
});
afterAll(() => {
  for (const [name, original] of originals) {
    if (original === undefined) Reflect.deleteProperty(HTMLDialogElement.prototype, name);
    else Object.defineProperty(HTMLDialogElement.prototype, name, original);
  }
});
afterEach(cleanup);

async function open() {
  const route = createRootRoute({ component: TrialScreen });
  const router = createRouter({ routeTree: route, history: createMemoryHistory({ initialEntries: ['/'] }) });
  render(
    <ToastProvider>
      <RouterProvider router={router} />
    </ToastProvider>,
  );
  await screen.findByRole('heading', { level: 1, name: 'Tonight' });
}

const region = (name: string) => screen.getByRole('region', { name });
const product = (name: string) =>
  within(region('Products')).getByRole('button', { name: new RegExp(`^${name}(?!.*One less)`) });
const tap = (name: string) => {
  fireEvent.click(product(name));
};
const bar = () => screen.queryByRole('group', { name: 'Actions for this order' });
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const summary = (count: string, amount: number) => `${count} · ${format.cents(cents(amount))}`;
const revenue = () => within(screen.getByRole('group', { name: 'Revenue tonight' }));
const tonight = () => screen.getByRole('meter', { name: 'Tonight' }).getAttribute('aria-valuetext');
const orders = () => within(region('Latest orders')).queryAllByRole('listitem');
const texts = () => orders().map((item) => item.textContent);

function orderFor(member: string) {
  fireEvent.click(button('Choose member'));
  const dialog = screen.getByRole('dialog', { name: 'Who is this for?' });
  act(() => {
    fireEvent.click(within(dialog).getByRole('button', { name: new RegExp(member) }));
  });
}

describe('trial-screen/AC-1: a tapped product is counted and the bar shows number and total', () => {
  test('trial-screen/AC-1: two of one and one of another, one less, and clear', async () => {
    await open();
    expect(bar()).toBeNull();
    tap('Cola');
    tap('Cola');
    tap('Coffee');
    expect(product('Cola').textContent).toMatch(/2 chosen/);
    expect(product('Coffee').textContent).toMatch(/1 chosen/);
    expect(screen.getByText(summary('3 products', 550))).toBeDefined();

    fireEvent.click(button('One less Cola'));
    expect(product('Cola').textContent).toMatch(/1 chosen/);
    expect(screen.getByText(summary('2 products', 350))).toBeDefined();

    fireEvent.click(button('One less Coffee'));
    expect(screen.queryByRole('button', { name: 'One less Coffee' })).toBeNull();
    expect(screen.getByText(summary('1 product', 200))).toBeDefined();

    fireEvent.click(button('Clear'));
    expect(bar()).toBeNull();
    expect(product('Cola').textContent).toMatch(/96 left/);
  });
});

describe('trial-screen/AC-2: never more than the stock, and out says so', () => {
  test('trial-screen/AC-2: the last one is counted once and the row keeps the focus', async () => {
    await open();
    const lager = product('Lager');
    lager.focus();
    act(() => {
      lager.click();
      lager.click();
    });
    expect(lager.textContent).toMatch(/1 chosen/);
    expect(lager.textContent).toMatch(/nothing left/);
    expect(lager.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(lager);
    expect(screen.getByText(summary('1 product', 240))).toBeDefined();
  });

  test('trial-screen/AC-2: a product that is out says Out and counts nothing', async () => {
    await open();
    const soda = product('Orange soda');
    expect(soda.textContent).toMatch(/Out/);
    expect(soda.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(soda);
    expect(bar()).toBeNull();
  });
});

describe('trial-screen/AC-3: choosing a member places the order', () => {
  test('trial-screen/AC-3: the order stands on top, the figures move, the bar goes and a message names the member', async () => {
    await open();
    expect(revenue().getByText(format.cents(cents(41235)))).toBeDefined();
    expect(tonight()).toBe('138');
    tap('Cola');
    tap('Cola');
    tap('Coffee');
    orderFor('Lisa Bakker');

    expect(texts()).toHaveLength(5);
    expect(texts()[0]).toContain('Lisa Bakker');
    expect(texts()[0]).toContain('2 × Cola, 1 × Coffee · just now');
    expect(texts()[0]).toContain(format.cents(cents(550)));
    expect(revenue().getByText(format.cents(cents(41785)))).toBeDefined();
    expect(tonight()).toBe('139');
    expect(product('Cola').textContent).toMatch(/94 left/);
    expect(bar()).toBeNull();
    expect(screen.getByText('Ordered for Lisa Bakker')).toBeDefined();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('trial-screen/AC-3: closing the dialog without a member keeps the choice', async () => {
    await open();
    tap('Cola');
    fireEvent.click(button('Choose member'));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText(summary('1 product', 200))).toBeDefined();
    expect(texts()).toHaveLength(4);
  });
});

describe('trial-screen/AC-4: undo takes back exactly that order', () => {
  test('trial-screen/AC-4: the first of two placed orders goes, the second and the next choice stay', async () => {
    await open();
    tap('Cola');
    orderFor('Lisa Bakker');
    tap('Coffee');
    orderFor('Kees Mulder');
    tap('Radler 0.0');

    fireEvent.click(button('Undo order 5 of Lisa Bakker'));

    expect(texts()).toHaveLength(5);
    expect(texts()[0]).toContain('Kees Mulder');
    expect(screen.queryByRole('button', { name: 'Undo order 5 of Lisa Bakker' })).toBeNull();
    expect(revenue().getByText(format.cents(cents(41385)))).toBeDefined();
    expect(tonight()).toBe('139');
    expect(product('Cola').textContent).toMatch(/96 left/);
    expect(product('Coffee').textContent).toMatch(/239 left/);
    expect(screen.getByText(summary('1 product', 260))).toBeDefined();
    expect(screen.getByText('Order of Lisa Bakker undone')).toBeDefined();
  });

  test('trial-screen/AC-4: every Undo has a name of its own, and without orders the list says so', async () => {
    await open();
    tap('Cola');
    orderFor('Lisa Bakker');
    tap('Cola');
    orderFor('Lisa Bakker');
    const names = within(region('Latest orders'))
      .getAllByRole('button', { name: /^Undo/ })
      .map((undo) => undo.getAttribute('aria-label'));
    expect(names).toHaveLength(6);
    expect(new Set(names).size).toBe(6);

    for (const name of names) fireEvent.click(button(String(name)));
    expect(orders()).toHaveLength(0);
    expect(within(region('Latest orders')).getByText('No orders left.')).toBeDefined();
    expect(tonight()).toBe('134');
  });
});

const almostEmpty = () =>
  within(region('Almost empty'))
    .getAllByRole('meter')
    .map((meter) => ({
      name: meter.getAttribute('aria-labelledby'),
      words: meter.getAttribute('aria-valuetext'),
      fill: /bg-(?:chart-\d|primary)/.exec(meter.innerHTML)?.[0],
    }))
    .map(({ name, words, fill }) => [document.getElementById(String(name))?.textContent, words, fill]);

describe('trial-screen: the sample figures follow the sample data', () => {
  test('trial-screen: Almost empty shows the two lowest against their full stock, in the color of their kind', async () => {
    await open();
    expect(almostEmpty()).toStrictEqual([
      ['Orange soda', '0 of 24', 'bg-chart-1'],
      ['Lager', '1 of 12', 'bg-chart-2'],
    ]);
  });

  test('trial-screen: the revenue is 12% above yesterday and follows orders and undo', async () => {
    await open();
    expect(revenue().getByText('12% more than yesterday')).toBeDefined();
    fireEvent.click(button('Undo order 2 of Trombones'));
    expect(revenue().getByText('6% more than yesterday')).toBeDefined();
    tap('Cola');
    orderFor('Lisa Bakker');
    expect(revenue().getByText('7% more than yesterday')).toBeDefined();
  });

  test.each([
    { now: 27000, percent: 10, direction: 'down' },
    { now: 30001, percent: 0, direction: 'flat' },
    { now: 45000, percent: 50, direction: 'up' },
  ])('trial-screen: $now against 30000 yesterday reads $direction', ({ now, percent, direction }) => {
    expect(revenueChange(cents(now), cents(30000))).toStrictEqual({ percent, direction });
  });
});
