import { useId } from 'react';
import { useController, type UseFormReturn } from 'react-hook-form';
import type { z } from 'zod';
import { ApiError } from '#core/web/lib/api-client.ts';
import type { customerItem } from '#shared/contracts/customers.ts';
import { copy } from '#web/copy/ui.ts';
import {
  Button,
  Dialog,
  Field,
  Form,
  FormField,
  Input,
  Textarea,
  useErrorText,
  useToast,
  useZodForm,
} from '#web/ui/index.ts';
import { customerSchema, type CustomerFormInput, type CustomerValues } from './customer-schema.ts';
import { useCreateCustomer, useUpdateCustomer } from './queries.ts';

type CustomerItem = z.output<typeof customerItem>;

const texts = copy.customers.dialog;

// The note: FormField is for single-line fields; a multi-line note is a Field with a Textarea through the controller
// (as the file field on /bestanden).
function NoteField({ form }: { readonly form: UseFormReturn<CustomerFormInput, unknown, CustomerValues> }) {
  const { field, fieldState } = useController({ control: form.control, name: 'note' });
  const id = useId();
  const error = fieldState.error?.message;
  return (
    <Field id={id} label={texts.note} error={error}>
      <Textarea
        id={id}
        name={field.name}
        value={field.value}
        ref={field.ref}
        onChange={field.onChange}
        onBlur={field.onBlur}
        aria-invalid={error !== undefined}
        aria-describedby={error === undefined ? undefined : `${id}-fout`}
      />
    </Field>
  );
}

function CustomerForm({ customer, onDone }: { readonly customer: CustomerItem | null; readonly onDone: () => void }) {
  const create = useCreateCustomer();
  const update = useUpdateCustomer(customer?.id ?? '');
  const toast = useToast();
  const errorText = useErrorText();
  const form = useZodForm(customerSchema, {
    name: customer?.name ?? '',
    email: customer?.email ?? '',
    note: customer?.note ?? '',
  });
  const submit = async (values: CustomerValues) => {
    try {
      await (customer === null ? create : update).mutateAsync(values);
    } catch (error) {
      // A customer deleted in the meantime: the text of NOT_FOUND as a toast, the list reloads (spec, edge cases).
      if (!(error instanceof ApiError) || error.code !== 'NOT_FOUND') throw error;
      toast.error(errorText(error));
      onDone();
      return;
    }
    toast.success(customer === null ? copy.customers.added : copy.customers.saved);
    onDone();
  };
  return (
    <Form
      form={form}
      onSubmit={submit}
      submitLabel={texts.submit}
      secondaryAction={
        <Button variant="outline" onClick={onDone}>
          {texts.cancel}
        </Button>
      }
    >
      <FormField form={form} name="name" label={texts.name}>
        {(field) => <Input {...field} autoComplete="off" />}
      </FormField>
      <FormField form={form} name="email" label={texts.email}>
        {(field) => <Input {...field} type="email" autoComplete="off" />}
      </FormField>
      <NoteField form={form} />
    </Form>
  );
}

interface CustomerDialogProps {
  readonly open: boolean;
  // null: create; a customer: edit (the same form, prefilled).
  readonly customer: CustomerItem | null;
  readonly onOpenChange: (open: boolean) => void;
}

// Create and edit (customers/AC-13): the dialog puts the focus on the name field and returns it to the button that
// opened it (native <dialog>); the form is mounted per opening, so it is empty or prefilled every time.
export function CustomerDialog({ open, customer, onOpenChange }: CustomerDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={customer === null ? texts.createTitle : texts.editTitle}>
      {open ? (
        <CustomerForm
          customer={customer}
          onDone={() => {
            onOpenChange(false);
          }}
        />
      ) : null}
    </Dialog>
  );
}
