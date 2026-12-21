import type { z } from 'zod';
import type { customerItem } from '#shared/contracts/customers.ts';
import { customerSchema, type CustomerFormValues } from '#shared/schemas/customer.ts';
import { copy } from '#web/copy/ui.ts';
import { Button, Dialog, Form, FormField, Input, Textarea, useToast, useZodForm } from '#web/ui/index.ts';
import { useCreateCustomer, useUpdateCustomer } from './queries.ts';

export type CustomerItem = z.output<typeof customerItem>;

const texts = copy.customers;

function useSaveCustomer(customer: CustomerItem | null) {
  const create = useCreateCustomer();
  const update = useUpdateCustomer();
  return async (values: CustomerFormValues) => {
    if (customer === null) await create.mutateAsync(values);
    else await update.mutateAsync({ id: customer.id, ...values });
  };
}

function CustomerFormBody({
  customer,
  onClose,
}: {
  readonly customer: CustomerItem | null;
  readonly onClose: () => void;
}) {
  const toast = useToast();
  const save = useSaveCustomer(customer);
  const editing = customer !== null;
  const form = useZodForm(customerSchema, {
    name: customer?.name ?? '',
    email: customer?.email ?? '',
    note: customer?.note ?? '',
  });
  const submit = async (values: CustomerFormValues) => {
    await save(values);
    toast.success(editing ? texts.saved : texts.created);
    onClose();
  };
  return (
    <Form
      form={form}
      onSubmit={submit}
      submitLabel={editing ? texts.editDialog.submit : texts.createDialog.submit}
      secondaryAction={
        <Button variant="outline" onClick={onClose}>
          {texts.cancel}
        </Button>
      }
    >
      <FormField form={form} name="name" label={texts.name}>
        {(field) => <Input {...field} autoComplete="off" />}
      </FormField>
      <FormField form={form} name="email" label={texts.email}>
        {(field) => <Input {...field} inputMode="email" autoComplete="off" />}
      </FormField>
      <FormField form={form} name="note" label={texts.note}>
        {(field) => <Textarea {...field} />}
      </FormField>
    </Form>
  );
}

// Create/edit dialog (customers/AC-15, AC-16): `customer === null` creates, otherwise edits that customer. The form is
// only mounted while open, so every opening starts from the current values (empty when creating). The dialog puts the
// focus on the first field and returns it to the opening button on closing (native <dialog>).
export function CustomerDialog(props: {
  readonly open: boolean;
  readonly customer: CustomerItem | null;
  readonly onClose: () => void;
}) {
  const { open, customer, onClose } = props;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={customer === null ? texts.createDialog.title : texts.editDialog.title}
    >
      {open ? <CustomerFormBody key={customer?.id ?? 'new'} customer={customer} onClose={onClose} /> : null}
    </Dialog>
  );
}
