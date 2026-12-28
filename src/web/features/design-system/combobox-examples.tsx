import { useState } from 'react';
import { z } from 'zod';
import { ApiError } from '#core/web/lib/api-client.ts';
import { Button, Combobox, Dialog, Field, Form, FormComboboxField, Section, Select, useZodForm } from '#web/ui/kit.ts';

const options = [
  { value: 'user', label: 'User' },
  { value: 'admin', label: 'Administrator' },
  { value: 'disabled', label: 'Disabled', disabled: true },
];
const texts = { placeholder: 'Choose an option', emptyText: 'No results.' };
const schema = z
  .object({ role: z.string().min(1, 'Choose a role.'), preference: z.string().min(1, 'Choose a preference.') })
  .strict();

export function ComboboxExamples() {
  return (
    <>
      <Section id="example-combobox" title="Combobox" description="One choice from a long list, with search." framed>
        <p>
          Search by label. Choose with Enter or a click; Escape or Tab keeps your previous choice. Clear empties the
          choice.
        </p>
        <StandaloneComboboxes />
        <ComboboxDialogExample />
      </Section>
      <Section
        id="example-form-combobox"
        title="FormComboboxField"
        description="A Combobox inside a Form, with validation."
        framed
      >
        <p>Send it empty to see validation, or choose a server field error. Cancel also restores a running search.</p>
        <ComboboxFormExample />
      </Section>
    </>
  );
}

function StandaloneComboboxes() {
  const [value, setValue] = useState('user');
  const [empty, setEmpty] = useState('');
  return (
    <div className="flex max-w-sm flex-col gap-4">
      <Field id="combobox-role" label="Role">
        <Combobox
          id="combobox-role"
          value={value}
          onValueChange={setValue}
          options={options}
          {...texts}
          clearable
          clearLabel="Clear choice"
        />
      </Field>
      <Field id="combobox-preference" label="Preference">
        <Combobox id="combobox-preference" value={empty} onValueChange={setEmpty} options={options} {...texts} />
      </Field>
      <Field id="combobox-disabled" label="Disabled">
        <Combobox
          id="combobox-disabled"
          value="user"
          onValueChange={() => undefined}
          options={options}
          {...texts}
          disabled
          clearable
          clearLabel="Clear choice"
        />
      </Field>
      <Field id="combobox-invalid" label="Role: invalid" description="Choose an option" error="Choose a role.">
        <Combobox
          id="combobox-invalid"
          value=""
          onValueChange={() => undefined}
          options={[]}
          {...texts}
          aria-invalid
          aria-describedby="combobox-invalid-hulp combobox-invalid-fout"
        />
      </Field>
      <output aria-label="Role value">{value}</output>
    </div>
  );
}

function ComboboxDialogExample() {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  return (
    <>
      <Button
        variant="outline"
        onClick={() => {
          setOpen(true);
        }}
      >
        Combobox in dialog
      </Button>
      <Dialog open={open} onOpenChange={setOpen} title="Combobox in dialog" description="Choose a role.">
        <div className="flex flex-col gap-4 pb-4">
          <Field id="combobox-dialog-role" label="Role">
            <Combobox
              id="combobox-dialog-role"
              value={value}
              onValueChange={setValue}
              options={options}
              {...texts}
              clearable
              clearLabel="Clear choice"
            />
          </Field>
          <Button
            variant="outline"
            onClick={() => {
              setOpen(false);
            }}
          >
            Cancel
          </Button>
        </div>
      </Dialog>
    </>
  );
}

function ComboboxFormExample() {
  const form = useZodForm(schema, { role: '', preference: 'user' });
  const [mode, setMode] = useState('success');
  const [disabled, setDisabled] = useState(false);
  const [sent, setSent] = useState<z.output<typeof schema> | null>(null);
  return (
    <div className="flex max-w-sm flex-col gap-4">
      <Field id="combobox-submit-mode" label="Outcome of sending">
        <Select
          id="combobox-submit-mode"
          value={mode}
          options={[
            { value: 'success', label: 'Success' },
            { value: 'field', label: 'Server field error' },
          ]}
          onChange={(event) => {
            setMode(event.currentTarget.value);
            form.clearErrors();
          }}
        />
      </Field>
      <Button
        variant="outline"
        onClick={() => {
          setDisabled(!disabled);
        }}
      >
        {disabled ? 'Enable fields' : 'Disable fields'}
      </Button>
      <Button
        variant="outline"
        onClick={() => {
          form.reset();
          setSent(null);
        }}
      >
        Cancel
      </Button>
      <Form
        form={form}
        submitLabel="Send"
        fieldForCode={{ ALREADY_EXISTS: 'role' }}
        onSubmit={(values) => {
          setSent(null);
          if (mode === 'field') return Promise.reject(new ApiError('ALREADY_EXISTS', 409));
          setSent(values);
          return Promise.resolve();
        }}
      >
        <FormComboboxField
          form={form}
          name="role"
          label="Role"
          options={options}
          disabled={disabled}
          {...texts}
          description="Choose a role."
          clearable
          clearLabel="Clear choice"
        />
        <FormComboboxField
          form={form}
          name="preference"
          disabled={disabled}
          label="Preference"
          options={options}
          {...texts}
          clearable
          clearLabel="Clear choice"
        />
      </Form>
      {sent === null ? null : <output>{JSON.stringify(sent)}</output>}
    </div>
  );
}
