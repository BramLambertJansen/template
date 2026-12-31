import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { ApiError } from '#core/web/lib/api-client.ts';
import {
  Button,
  Field,
  Form,
  FormCheckboxField,
  FormField,
  FormRadioGroupField,
  Input,
  Section,
  Select,
  useZodForm,
} from '#web/ui/kit.ts';

const roles = [
  { value: 'user', label: 'User' },
  { value: 'admin', label: 'Administrator' },
];
const schema = z
  .object({
    name: z.string().min(1, 'Enter a name.'),
    role: z.string().min(1, 'Choose a role.'),
    notifications: z.boolean().refine((value) => value, 'Turn on notifications for this example.'),
    preference: z.string().min(1, 'Choose a preference.'),
  })
  .strict();

export function FormStateExamples() {
  return (
    <>
      <Section
        id="example-form-states"
        title="Form: states"
        description="All states of a form: errors, server error, busy and disabled."
        framed
      >
        <p>
          Send the empty form to see field validation. Fill in all fields to see the chosen outcome. In the pending
          state the form stays busy until you choose Finish. All outcomes are local.
        </p>
        <FormSubmissionExample />
      </Section>
      <Section
        title="Input and Select: disabled and invalid"
        description="Disabled and invalid, with label and linked error text."
        framed
      >
        <InputStatesExample />
      </Section>
    </>
  );
}

function FormSubmissionExample() {
  const form = useZodForm(schema, { name: '', role: '', notifications: false, preference: '' });
  const [mode, setMode] = useState('success');
  const [disabled, setDisabled] = useState(false);
  const [done, setDone] = useState(false);
  const release = useRef<(() => void) | null>(null);
  useEffect(() => () => release.current?.(), []);
  const submit = () => {
    setDone(false);
    if (mode === 'server') return Promise.reject(new Error('Example error'));
    if (mode === 'field') return Promise.reject(new ApiError('ALREADY_EXISTS', 409));
    if (mode === 'pending')
      return new Promise<void>((resolve) => {
        release.current = resolve;
      });
    setDone(true);
    return Promise.resolve();
  };
  return (
    <div className="flex max-w-sm flex-col gap-4">
      <Field id="form-example-mode" label="Outcome of sending">
        <Select
          id="form-example-mode"
          value={mode}
          disabled={form.formState.isSubmitting}
          options={[
            { value: 'success', label: 'Success' },
            { value: 'server', label: 'Server error' },
            { value: 'field', label: 'Server error on Name' },
            { value: 'pending', label: 'Stays busy until Finish' },
          ]}
          onChange={(event) => {
            setMode(event.currentTarget.value);
            form.clearErrors();
            setDone(false);
          }}
        />
      </Field>
      <Button
        variant="outline"
        disabled={form.formState.isSubmitting}
        onClick={() => {
          setDisabled(!disabled);
        }}
      >
        {disabled ? 'Enable fields' : 'Disable fields'}
      </Button>
      <Form
        key={mode}
        form={form}
        onSubmit={submit}
        submitLabel="Send example"
        fieldForCode={{ ALREADY_EXISTS: 'name' }}
      >
        <FormField form={form} name="name" label="Name" description="Required for this example.">
          {(field) => <Input {...field} disabled={disabled} />}
        </FormField>
        <FormField form={form} name="role" label="Role">
          {(field) => (
            <Select {...field} disabled={disabled} options={[{ value: '', label: 'Choose a role' }, ...roles]} />
          )}
        </FormField>
        <FormCheckboxField
          form={form}
          name="notifications"
          label="Notifications"
          disabled={disabled}
          description="Turn on to send."
        />
        <FormRadioGroupField
          form={form}
          name="preference"
          label="Preference"
          options={roles}
          disabled={disabled}
          description="Make a choice."
        />
      </Form>
      <Button
        variant="outline"
        disabled={!form.formState.isSubmitting}
        onClick={() => {
          release.current?.();
          release.current = null;
          setDone(true);
        }}
      >
        Finish
      </Button>
      {done ? <p role="status">Example sent.</p> : null}
    </div>
  );
}

function InputStatesExample() {
  return (
    <div className="flex max-w-sm flex-col gap-4">
      <Field id="example-input-disabled" label="Name: disabled">
        <Input id="example-input-disabled" defaultValue="Ada" disabled />
      </Field>
      <Field id="example-select-disabled" label="Role: disabled">
        <Select id="example-select-disabled" options={roles} disabled />
      </Field>
      <Field id="example-input-invalid" label="Name: invalid" error="Enter a name.">
        <Input id="example-input-invalid" aria-invalid aria-describedby="example-input-invalid-fout" />
      </Field>
      <Field id="example-select-invalid" label="Role: invalid" error="Choose a role.">
        <Select
          id="example-select-invalid"
          aria-invalid
          aria-describedby="example-select-invalid-fout"
          options={[
            { value: '', label: 'Choose a role' },
            ...roles,
            { value: 'owner', label: 'Owner (not available)', disabled: true },
          ]}
        />
      </Field>
    </div>
  );
}
