import type { z } from 'zod';
import type { customerItem } from '#shared/contracts/customers.ts';
import { copy } from '#web/copy/ui.ts';
import { ConfirmDialog, useToast } from '#web/ui/index.ts';
import { useDeleteCustomer } from './queries.ts';

type CustomerItem = z.output<typeof customerItem>;

// Delete after confirmation (spec customers). A customer deleted in the meantime shows the NOT_FOUND text in the
// confirmation and the list is fetched again.
export function DeleteCustomerDialog({
  customer,
  onClose,
  onDeleted,
}: {
  readonly customer: CustomerItem | null;
  readonly onClose: () => void;
  readonly onDeleted: () => void;
}) {
  const remove = useDeleteCustomer();
  const toast = useToast();
  return (
    <ConfirmDialog
      open={customer !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={copy.customers.deleteDialog.title}
      description={copy.customers.deleteDialog.description(customer?.name ?? '')}
      confirmLabel={copy.customers.delete}
      busy={remove.isPending}
      error={remove.error}
      onConfirm={() => {
        if (customer === null) return;
        remove.mutate(customer.id, {
          onSuccess: () => {
            toast.success(copy.customers.deleted);
            onDeleted();
          },
        });
      }}
    />
  );
}
