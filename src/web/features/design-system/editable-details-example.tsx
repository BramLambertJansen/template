import { useState } from 'react';
import { z } from 'zod';
import { accountPaths } from '#shared/account.ts';
import {
  Button,
  ConfirmDialog,
  DescriptionList,
  EditableSection,
  Form,
  FormChanges,
  FormField,
  Input,
  NavLink,
  Notice,
  Section,
  UnsavedChangesGuard,
  useZodForm,
} from '#web/ui/kit.ts';

const schema = z
  .object({
    name: z.string().min(1, 'Enter a name.'),
    email: z.email('Enter a valid email address.'),
  })
  .strict();
const initial = { name: 'Anna de Vries', email: 'anna@example.test' };
const summary = {
  title: 'Check your input',
  fields: [
    { name: 'name', label: 'Name' },
    { name: 'email', label: 'Email address' },
  ],
} as const;

export function EditableDetailsExample() {
  const [saved, setSaved] = useState(initial);
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [done, setDone] = useState(false);
  const form = useZodForm(schema, saved);
  const close = () => {
    form.reset(saved);
    setEditing(false);
    setConfirm(false);
  };
  return (
    <Section
      id="example-editable-details"
      title="View and edit details"
      description="A detail page that is edited block by block, with a warning when you leave."
      framed
    >
      <p>
        This example stores locally. Edit the details, check the errors or try to leave the page with changed input.
      </p>
      <Notice>{done ? 'Change saved.' : 'Example data; changes do not leave the browser.'}</Notice>
      <EditableSection
        title="Contact details"
        editing={editing}
        editLabel="Edit contact details"
        onEdit={() => {
          setEditing(true);
          setDone(false);
        }}
        summary={
          <DescriptionList
            items={[
              { id: 'name', term: 'Name', value: saved.name },
              { id: 'email', term: 'Email address', value: saved.email },
            ]}
          />
        }
      >
        <Form
          form={form}
          submitLabel="Save contact details"
          errorSummary={summary}
          onSubmit={(values) => {
            setSaved(values);
            form.reset(values);
            setEditing(false);
            setDone(true);
            return Promise.resolve();
          }}
          secondaryAction={
            <Button
              variant="outline"
              onClick={() => {
                if (form.formState.isDirty) setConfirm(true);
                else close();
              }}
            >
              Cancel
            </Button>
          }
        >
          <FormField form={form} name="name" label="Name">
            {(field) => <Input {...field} autoComplete="name" />}
          </FormField>
          <FormField form={form} name="email" label="Email address">
            {(field) => <Input {...field} autoComplete="email" />}
          </FormField>
          <FormChanges form={form} message="Unsaved changes" discardLabel="Clear changes" focusOnDiscard="name" />
        </Form>
      </EditableSection>
      <NavLink href={accountPaths.accounts}>Back to accounts</NavLink>
      <UnsavedChangesGuard
        when={editing && form.formState.isDirty}
        busy={form.formState.isSubmitting}
        title="Leave page?"
        description="You have unsaved changes. They are lost when you leave."
        discardLabel="Discard changes and leave"
      />
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Discard changes?"
        description="The saved data is kept."
        confirmLabel="Discard changes"
        onConfirm={close}
      />
    </Section>
  );
}
