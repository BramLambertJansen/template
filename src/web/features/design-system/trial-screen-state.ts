import { cents, type Cents } from '#core/shared/money.ts';
import {
  almostEmptyShown,
  initialOrderCount,
  initialOrders,
  initialRevenue,
  initialStock,
  products,
  type Order,
  type OrderLine,
  type Product,
  type ProductId,
  type Quantities,
} from './trial-screen-data.ts';

// What a visitor does with the example screen; it lives in the memory of the page. A reducer, so two quick taps count on
// each other and never pass the stock.
export interface TrialState {
  readonly stock: Quantities;
  readonly chosen: Partial<Quantities>;
  readonly orders: readonly Order[];
  readonly revenue: Cents;
  readonly orderCount: number;
  readonly nextNumber: number;
}

export type TrialAction =
  | { readonly type: 'add' | 'less'; readonly product: ProductId }
  | { readonly type: 'clear' }
  | { readonly type: 'place'; readonly member: string }
  | { readonly type: 'undo'; readonly number: number };

export const initialState: TrialState = {
  stock: initialStock,
  chosen: {},
  orders: initialOrders,
  revenue: initialRevenue,
  orderCount: initialOrderCount,
  nextNumber: initialOrders.length + 1,
};

export function chosenLines(chosen: TrialState['chosen']): readonly OrderLine[] {
  return products.flatMap(({ id }) => {
    const count = chosen[id] ?? 0;
    return count === 0 ? [] : [{ product: id, count }];
  });
}

export function totalOf(lines: readonly OrderLine[]): Cents {
  const price = (id: ProductId) => products.find((product) => product.id === id)?.price ?? 0;
  return cents(lines.reduce((total, line) => total + price(line.product) * line.count, 0));
}

/** The products with the smallest share of their full stock, the lowest first. */
export function lowestStock(stock: Quantities): readonly Product[] {
  const share = ({ id, full }: Product) => stock[id] / full;
  return products.toSorted((first, second) => share(first) - share(second)).slice(0, almostEmptyShown);
}

/** The difference with yesterday in whole percents, and which way it goes. */
export function revenueChange(now: Cents, yesterday: Cents) {
  const percent = Math.round((Math.abs(now - yesterday) / yesterday) * 100);
  const direction = percent === 0 ? 'flat' : now > yesterday ? 'up' : 'down';
  return { percent, direction } as const;
}

function moveStock(stock: Quantities, lines: readonly OrderLine[], sign: 1 | -1): Quantities {
  const next = { ...stock };
  for (const line of lines) next[line.product] += sign * line.count;
  return next;
}

function count(state: TrialState, product: ProductId, step: 1 | -1): TrialState {
  const wanted = (state.chosen[product] ?? 0) + step;
  if (wanted < 0 || wanted > state.stock[product]) return state;
  return { ...state, chosen: { ...state.chosen, [product]: wanted } };
}

function place(state: TrialState, member: string): TrialState {
  const lines = chosenLines(state.chosen);
  if (lines.length === 0) return state;
  const amount = totalOf(lines);
  return {
    stock: moveStock(state.stock, lines, -1),
    chosen: {},
    orders: [{ number: state.nextNumber, member, lines, amount, at: null }, ...state.orders],
    revenue: cents(state.revenue + amount),
    orderCount: state.orderCount + 1,
    nextNumber: state.nextNumber + 1,
  };
}

function undo(state: TrialState, number: number): TrialState {
  const order = state.orders.find((candidate) => candidate.number === number);
  if (order === undefined) return state;
  return {
    ...state,
    stock: moveStock(state.stock, order.lines, 1),
    orders: state.orders.filter((candidate) => candidate !== order),
    revenue: cents(state.revenue - order.amount),
    orderCount: state.orderCount - 1,
  };
}

export function trialReducer(state: TrialState, action: TrialAction): TrialState {
  switch (action.type) {
    case 'add':
      return count(state, action.product, 1);
    case 'less':
      return count(state, action.product, -1);
    case 'clear':
      return { ...state, chosen: {} };
    case 'place':
      return place(state, action.member);
    case 'undo':
      return undo(state, action.number);
  }
}
