import { useState } from 'react';
import { z } from 'zod';
import {
  Button,
  DropdownMenu,
  AsyncView,
  EmptyState,
  StatusBadge,
  Checkbox,
  Form,
  FormCheckboxField,
  FormField,
  FormRadioGroupField,
  RadioGroup,
  Section,
  Textarea,
  useUiTexts,
  useZodForm,
} from '#web/ui/kit.ts';
import { useEmptyExampleQuery } from './queries.ts';

const schema = z
  .object({ name: z.string().min(1, 'Enter a name.'), notifications: z.boolean(), role: z.enum(['user', 'admin']) })
  .strict();
const roles = [
  { value: 'user', label: 'User' },
  { value: 'admin', label: 'Administrator' },
];

function FormControlsExample() {
  const form = useZodForm(schema, { name: '', notifications: false, role: 'user' });
  const [sent, setSent] = useState<z.output<typeof schema> | null>(null);
  return (
    <div className="flex max-w-sm flex-col gap-4">
      <Form
        form={form}
        submitLabel="Send"
        onSubmit={(values) => {
          setSent(values);
          return Promise.resolve();
        }}
        secondaryAction={
          <Button
            variant="outline"
            onClick={() => {
              form.reset();
              setSent(null);
            }}
          >
            Cancel
          </Button>
        }
      >
        <FormField form={form} name="name" label="Name" description="Name">
          {(field) => <Textarea {...field} />}
        </FormField>
        <FormCheckboxField form={form} name="notifications" label="Notifications" description="Notifications" />
        <FormRadioGroupField form={form} name="role" label="Role" options={roles} description="Role" />
      </Form>
      {sent === null ? null : <output>{JSON.stringify(sent)}</output>}
    </div>
  );
}

function DisabledControlsExample() {
  return (
    <div className="flex max-w-sm flex-col gap-4">
      <Textarea aria-label="Name" value="Name" disabled />
      <Checkbox label="Notifications" defaultChecked disabled />
      <RadioGroup label="Role" value="admin" options={roles} disabled onValueChange={() => undefined} />
    </div>
  );
}

function InvalidControlsExample() {
  return (
    <div className="flex max-w-sm flex-col gap-4">
      <Textarea aria-label="Name" aria-invalid aria-describedby="textarea-example-error" defaultValue="" />
      <p id="textarea-example-error">Enter a name.</p>
      <Checkbox label="Notifications" aria-invalid aria-describedby="checkbox-example-error" />
      <p id="checkbox-example-error">Enter a name.</p>
      <RadioGroup label="Role" value="" options={roles} error="Enter a name." onValueChange={() => undefined} />
    </div>
  );
}

export function FormControlSections() {
  return (
    <>
      <Section
        id="example-controls"
        title="Textarea, Checkbox and RadioGroup"
        description="Long text, a yes-or-no choice and one choice from a few options."
        framed
      >
        <FormControlsExample />
      </Section>
      <Section title="Input fields: disabled" description="A field that cannot be changed now." framed>
        <DisabledControlsExample />
      </Section>
      <Section title="Input fields: invalid" description="A field with an error message." framed>
        <InvalidControlsExample />
      </Section>
    </>
  );
}

export function StatusSections() {
  return (
    <>
      <Section id="example-badges" title="StatusBadge" description="The status of an item in a list or table." framed>
        <div className="flex flex-wrap gap-3">
          <StatusBadge tone="neutral">Invited</StatusBadge>
          <StatusBadge tone="accent">Active</StatusBadge>
          <StatusBadge tone="destructive">Blocked</StatusBadge>
          <StatusBadge tone="success">Completed</StatusBadge>
          <StatusBadge tone="warning">Expires soon</StatusBadge>
        </div>
      </Section>
      <Section
        id="example-empty"
        title="EmptyState and AsyncView"
        description="What you show when there is nothing yet."
        framed
      >
        <EmptyExample />
      </Section>
    </>
  );
}

export function BusyButtonSection() {
  return (
    <Section title="Button: busy" description="A button during an action that takes a moment." framed>
      <BusyButtonExample />
    </Section>
  );
}

export function BusyMenuSection() {
  return (
    <Section title="DropdownMenu: busy" description="A menu item during an action that takes a moment." framed>
      <BusyMenuExample />
    </Section>
  );
}

function BusyButtonExample() {
  const [busy, setBusy] = useState(false);
  const uiTexts = useUiTexts();
  return (
    <div className="flex flex-wrap gap-3">
      <Button
        busy={busy}
        busyLabel={uiTexts.busy}
        onClick={() => {
          setBusy(true);
        }}
      >
        Send
      </Button>
      <Button
        variant="outline"
        onClick={() => {
          setBusy(false);
        }}
      >
        Cancel
      </Button>
      <Button busy busyLabel={uiTexts.busy}>
        Send
      </Button>
    </div>
  );
}

function BusyMenuExample() {
  const [busy, setBusy] = useState(false);
  const uiTexts = useUiTexts();
  return (
    <div className="flex flex-wrap gap-3">
      <DropdownMenu
        align="start"
        trigger={<Button variant="outline">Notifications</Button>}
        items={[
          {
            label: 'Send',
            busy,
            busyLabel: uiTexts.busy,
            onSelect: () => {
              setBusy(true);
            },
          },
          {
            label: 'Cancel',
            onSelect: () => {
              setBusy(false);
            },
          },
          { label: 'Blocked', disabled: true, onSelect: () => undefined },
          { label: 'Working…', busy: true, onSelect: () => undefined },
        ]}
      />
      {busy ? <p role="status">{uiTexts.busy}</p> : null}
    </div>
  );
}

function EmptyExample() {
  const query = useEmptyExampleQuery();
  const [done, setDone] = useState(false);
  const uiTexts = useUiTexts();
  return (
    <div className="flex flex-col gap-4">
      <EmptyState title={uiTexts.empty} />
      <AsyncView
        query={query}
        isEmpty={(items) => items.length === 0}
        emptyContent={
          <EmptyState
            title={uiTexts.empty}
            description={uiTexts.empty}
            action={
              <Button
                variant="outline"
                onClick={() => {
                  setDone(true);
                }}
              >
                Send
              </Button>
            }
          />
        }
      >
        {(items) => <p>{items.join(' ')}</p>}
      </AsyncView>
      {done ? <p role="status">Active</p> : null}
    </div>
  );
}
