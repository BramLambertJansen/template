import type { z } from 'zod';
import type { customerItem } from '#shared/contracts/customers.ts';

export type CustomerItem = z.output<typeof customerItem>;

// Create/edit dialog (spec customers, "Reuse and UX"): `customer === null` creates, otherwise edits that customer.
// `onClose` is called after a successful save and on "Annuleren"/Escape. Skeleton: not implemented yet.
export function CustomerDialog(props: {
  readonly open: boolean;
  readonly customer: CustomerItem | null;
  readonly onClose: () => void;
}) {
  if (props.open) throw new Error('not implemented');
  return null;
}
