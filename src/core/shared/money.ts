import { z } from 'zod';

// Amounts in whole cents (framework §5); never floats. zod 4: int() accepts only safe integers. Format only via lib/format.ts.
export const Cents = z.number().int().brand('Cents');
export type Cents = z.infer<typeof Cents>;

export function cents(value: number): Cents {
  return Cents.parse(value);
}
