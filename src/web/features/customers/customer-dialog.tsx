import type { z } from 'zod';
import type { customerItem } from '#shared/contracts/customers.ts';
import { copy } from '#web/copy/ui.ts';
import { Button, Dialog, Form, FormField, Input, Textarea, useToast, useZodForm } from '#web/ui/index.ts';
import { customerForm } from './customer-form.ts';
import { useCreateCustomer, useUpdateCustomer, type CustomerFields } from './queries.ts';

type CustomerItem = z.output<typeof customerItem>;

interface CustomerDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  // null: add; a customer: edit, prefilled from the list row (no extra GET).
  readonly customer: CustomerItem | null;
}

function CustomerForm({ customer, onDone }: { readonly customer: CustomerItem | null; readonly onDone: () => void }) {
  const create = useCreateCustomer();
  const update = useUpdateCustomer(customer?.id ?? '');
  const toast = useToast();
  const form = useZodForm(customerForm, {
    name: customer?.name ?? '',
    email: customer?.email ?? '',
    note: customer?.note ?? '',
  });
  const submit = async (fields: CustomerFields) => {
    await (customer === null ? create.mutateAsync(fields) : update.mutateAsync(fields));
    toast.success(customer === null ? copy.customers.created : copy.customers.saved);
    onDone();
  };
  return (
    <Form
      form={form}
      onSubmit={submit}
      submitLabel={copy.customers.dialog.submit}
      secondaryAction={
        <Button variant="outline" onClick={onDone}>
          {copy.customers.dialog.cancel}
        </Button>
      }
    >
      <FormField form={form} name="name" label={copy.customers.name}>
        {(field) => <Input {...field} autoComplete="off" />}
      </FormField>
      <FormField form={form} name="email" label={copy.customers.email} description={copy.customers.dialog.optional}>
        {(field) => <Input {...field} type="email" autoComplete="off" />}
      </FormField>
      <FormField form={form} name="note" label={copy.customers.note} description={copy.customers.dialog.optional}>
        {(field) => <Textarea {...field} />}
      </FormField>
    </Form>
  );
}

// One dialog for add and edit (spec customers): the modal starts empty on every open, so the form is prefilled again.
export function CustomerDialog({ open, onOpenChange, customer }: CustomerDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={customer === null ? copy.customers.dialog.addTitle : copy.customers.dialog.editTitle}
    >
      <CustomerForm
        customer={customer}
        onDone={() => {
          onOpenChange(false);
        }}
      />
    </Dialog>
  );
}
