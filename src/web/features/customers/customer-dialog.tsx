import { z } from 'zod';
import { customersCreateInput, type customersItem } from '#shared/contracts/customers.ts';
import { copy } from '#web/copy/ui.ts';
import { Button, Dialog, Form, FormField, Input, Textarea, useToast, useZodForm } from '#web/ui/index.ts';
import { useCreateCustomers, useUpdateCustomers } from './queries.ts';

type CustomersItem = z.output<typeof customersItem>;

// The form holds strings only (FormField); the shared field schema (spec customers OV-2) does the checking and the
// conversion of '' to null, so the messages are the same as on the server.
const customerFormSchema = z
  .object({ name: z.string(), email: z.string(), note: z.string() })
  // The transform only widens the type: the input of the shared schema allows null and undefined.
  .transform((values): z.input<typeof customersCreateInput> => values)
  .pipe(customersCreateInput);

function CustomerForm({ customer, onDone }: { readonly customer: CustomersItem | null; readonly onDone: () => void }) {
  const create = useCreateCustomers();
  const update = useUpdateCustomers();
  const toast = useToast();
  const form = useZodForm(customerFormSchema, {
    name: customer?.name ?? '',
    email: customer?.email ?? '',
    note: customer?.note ?? '',
  });
  const submit = async (values: z.output<typeof customerFormSchema>) => {
    if (customer === null) await create.mutateAsync(values);
    else await update.mutateAsync({ id: customer.id, ...values });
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
      <FormField form={form} name="name" label={copy.customers.dialog.name}>
        {(field) => <Input {...field} autoComplete="off" />}
      </FormField>
      <FormField
        form={form}
        name="email"
        label={copy.customers.dialog.email}
        description={copy.customers.dialog.optional}
      >
        {(field) => <Input {...field} type="email" autoComplete="off" />}
      </FormField>
      <FormField
        form={form}
        name="note"
        label={copy.customers.dialog.note}
        description={copy.customers.dialog.optional}
      >
        {(field) => <Textarea {...field} />}
      </FormField>
    </Form>
  );
}

interface CustomerDialogProps {
  readonly open: boolean;
  // The customer to edit; null creates a new one.
  readonly customer: CustomersItem | null;
  readonly onOpenChange: (open: boolean) => void;
}

// Create and edit in one dialog (spec customers, "Create and edit"). The form is only mounted while the dialog is open,
// so every opening starts with the current values.
export function CustomerDialog({ open, customer, onOpenChange }: CustomerDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={customer === null ? copy.customers.dialog.createTitle : copy.customers.dialog.editTitle}
    >
      {open ? (
        <CustomerForm
          key={customer?.id ?? 'new'}
          customer={customer}
          onDone={() => {
            onOpenChange(false);
          }}
        />
      ) : null}
    </Dialog>
  );
}
