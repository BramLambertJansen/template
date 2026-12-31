import { Beer, Coffee, CupSoda, Sandwich, Wine, type LucideIcon } from 'lucide-react';
import { cents, type Cents } from '#core/shared/money.ts';
import type { trialScreenTexts } from '#core/web/copy/design-system.ts';
import type { Kind } from '#web/ui/kit.ts';

// The sample data of the example screen (spec trial-screen): in the source, never fetched (R-WEB-08).
export type ProductId = keyof typeof trialScreenTexts.productNames;
export type Category = Exclude<keyof typeof trialScreenTexts.kinds, 'all'>;

export interface Product {
  readonly id: ProductId;
  readonly unit: keyof typeof trialScreenTexts.units;
  readonly price: Cents;
  readonly category: Category;
  readonly kind: Kind;
  readonly icon: LucideIcon;
  // The stock when the shelf is full.
  readonly full: number;
}

export const products: readonly Product[] = [
  { id: 'lager', unit: 'keg', price: cents(240), category: 'beer', kind: 2, icon: Beer, full: 12 },
  { id: 'wheat', unit: 'bottle', price: cents(350), category: 'beer', kind: 2, icon: Beer, full: 24 },
  { id: 'radler', unit: 'bottle', price: cents(260), category: 'beer', kind: 2, icon: Beer, full: 48 },
  { id: 'cola', unit: 'bottle', price: cents(200), category: 'soft', kind: 1, icon: CupSoda, full: 120 },
  { id: 'orange', unit: 'bottle', price: cents(200), category: 'soft', kind: 1, icon: CupSoda, full: 24 },
  { id: 'wine', unit: 'glass', price: cents(300), category: 'wine', kind: 4, icon: Wine, full: 24 },
  { id: 'coffee', unit: 'cup', price: cents(150), category: 'other', kind: 3, icon: Coffee, full: 300 },
  { id: 'toastie', unit: 'piece', price: cents(325), category: 'other', kind: 3, icon: Sandwich, full: 24 },
];

export type Quantities = Readonly<Record<ProductId, number>>;

export const initialStock: Quantities = {
  lager: 1,
  wheat: 18,
  radler: 41,
  cola: 96,
  orange: 0,
  wine: 11,
  coffee: 240,
  toastie: 14,
};

export const members: readonly string[] = ['Joost van Dam', 'Lisa Bakker', 'Trombones', 'Kees Mulder'];

export interface OrderLine {
  readonly product: ProductId;
  readonly count: number;
}

export interface Order {
  readonly number: number;
  readonly member: string;
  readonly lines: readonly OrderLine[];
  readonly amount: Cents;
  // ISO time; null for an order placed on this page, which reads "just now".
  readonly at: string | null;
}

// Newest first.
export const initialOrders: readonly Order[] = [
  {
    number: 4,
    member: 'Joost van Dam',
    lines: [
      { product: 'lager', count: 2 },
      { product: 'cola', count: 1 },
    ],
    amount: cents(680),
    at: '2026-12-31T21:42:00+01:00',
  },
  {
    number: 3,
    member: 'Lisa Bakker',
    lines: [{ product: 'wine', count: 1 }],
    amount: cents(300),
    at: '2026-12-31T21:39:00+01:00',
  },
  {
    number: 2,
    member: 'Trombones',
    lines: [
      { product: 'lager', count: 6 },
      { product: 'toastie', count: 2 },
    ],
    amount: cents(2090),
    at: '2026-12-31T21:31:00+01:00',
  },
  {
    number: 1,
    member: 'Kees Mulder',
    lines: [{ product: 'coffee', count: 1 }],
    amount: cents(150),
    at: '2026-12-31T21:28:00+01:00',
  },
];

export const initialRevenue = cents(41235);
export const initialOrderCount = 138;
export const ordersYesterday = 121;
export const revenueYesterday = cents(36817);
// How many products the card "Almost empty" shows.
export const almostEmptyShown = 2;
