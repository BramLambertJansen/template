import { useState } from 'react';
import { z } from 'zod';
import { accountPaths } from '#shared/account.ts';
import {
  Breadcrumbs,
  Button,
  CopyButton,
  DateInput,
  Field,
  Form,
  FormField,
  Input,
  PasswordInput,
  Section,
  useZodForm,
} from '#web/ui/kit.ts';

const schema = z
  .object({ password: z.string().min(1, 'Enter a password.'), date: z.iso.date('Enter a valid date.') })
  .strict();

// A page cannot give a file field a value; a DataTransfer can (jsdom has none). The change event shows the name.
function chooseSampleFile(input: HTMLInputElement | null) {
  if (input === null || typeof DataTransfer === 'undefined') return;
  const transfer = new DataTransfer();
  transfer.items.add(new File(['sample'], 'quarterly-report.pdf', { type: 'application/pdf' }));
  input.files = transfer.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function InputUtilitiesForm() {
  const form = useZodForm(schema, { password: '', date: '' });
  const [sent, setSent] = useState(false);
  return (
    <div className="flex max-w-sm flex-col gap-4">
      <Form
        form={form}
        submitLabel="Send example"
        onSubmit={() => {
          setSent(true);
          return Promise.resolve();
        }}
        secondaryAction={
          <Button
            variant="outline"
            onClick={() => {
              form.reset();
              setSent(false);
            }}
          >
            Clear
          </Button>
        }
      >
        <FormField form={form} name="password" label="Example password">
          {(field) => <PasswordInput {...field} autoComplete="new-password" />}
        </FormField>
        <FormField form={form} name="date" label="Example date" description="Choose a calendar date.">
          {(field) => <DateInput {...field} />}
        </FormField>
      </Form>
      {sent ? <p role="status">Example sent.</p> : null}
      <Field id="disabled-password" label="Disabled password">
        <PasswordInput id="disabled-password" defaultValue="example" disabled />
      </Field>
      <Field id="disabled-date" label="Disabled date">
        <DateInput id="disabled-date" defaultValue="2026-10-20" disabled />
      </Field>
      <Field
        id="example-file"
        label="Example file"
        description="Input with type file: the names of the chosen files, and a cross that takes them away."
      >
        <Input id="example-file" type="file" aria-describedby="example-file-hulp" />
      </Field>
      <Field id="example-file-chosen" label="Chosen file">
        <Input id="example-file-chosen" type="file" ref={chooseSampleFile} />
      </Field>
      <Field id="example-file-invalid" label="File with error" error="This file type is not allowed.">
        <Input id="example-file-invalid" type="file" aria-invalid aria-describedby="example-file-invalid-fout" />
      </Field>
      <Field id="bounded-date" label="Date within October" description="From 1 to 31 October 2026.">
        <DateInput
          id="bounded-date"
          min="2026-10-01"
          max="2026-10-31"
          defaultValue="2026-10-20"
          aria-describedby="bounded-date-hulp"
        />
      </Field>
    </div>
  );
}

export function InputUtilitiesSection() {
  return (
    <Section
      id="example-input-utilities"
      title="PasswordInput and DateInput"
      description="A password that you can show, and a date."
      framed
    >
      <InputUtilitiesForm />
    </Section>
  );
}

export function BreadcrumbsSection() {
  return (
    <Section
      id="example-breadcrumbs"
      title="Breadcrumbs"
      description="Shows where a page sits in the structure."
      framed
    >
      <Breadcrumbs
        label="Example breadcrumbs"
        items={[
          { id: 'home', label: 'Start', href: '/' },
          { id: 'accounts', label: 'Accounts', href: accountPaths.accounts },
        ]}
        currentPage="Account details with a long description"
      />
      <Breadcrumbs label="Breadcrumbs without a parent page" items={[]} currentPage="Design system" />
    </Section>
  );
}

export function CopyButtonSection() {
  return (
    <Section
      id="example-copy-button"
      title="CopyButton"
      description="Copy a value such as an address or code with one click."
      framed
    >
      <p>anna@example.test</p>
      <CopyButton value="anna@example.test" label="Copy email address" />
      <CopyButton value="anna@example.test" label="Copying disabled" disabled />
    </Section>
  );
}
