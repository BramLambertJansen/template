import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { accountPaths } from '#shared/account.ts';
import {
  Button,
  DescriptionList,
  FormCheckboxField,
  FormField,
  Input,
  NavLink,
  Notice,
  Section,
  UnsavedChangesGuard,
  useZodForm,
  Wizard,
  wizardStep,
} from '#web/ui/kit.ts';

const personal = z
  .object({ name: z.string().min(1, 'Enter a name.'), email: z.email('Enter a valid email address.') })
  .strict();
const address = z
  .object({
    street: z.string().min(1, 'Enter a street and house number.'),
    postcode: z.string().regex(/^\d{4} ?[A-Za-z]{2}$/, 'Enter a valid postcode, for example 1234 AB.'),
    city: z.string().min(1, 'Enter a city.'),
  })
  .strict();
const confirmation = z
  .object({ confirmed: z.boolean().refine((value) => value, 'Confirm the details to send.') })
  .strict();
const title = 'Check your input';

function useRegistrationForms() {
  const first = useZodForm(personal, { name: '', email: '' });
  const second = useZodForm(address, { street: '', postcode: '', city: '' });
  const third = useZodForm(confirmation, { confirmed: false });
  const details = first.watch();
  const place = second.watch();
  const steps = [
    wizardStep({
      id: 'gegevens',
      title: 'Details',
      form: first,
      errorSummary: {
        title,
        fields: [
          { name: 'name', label: 'Name' },
          { name: 'email', label: 'Email address' },
        ],
      },
      content: (
        <>
          <FormField form={first} name="name" label="Name">
            {(field) => <Input {...field} autoComplete="name" />}
          </FormField>
          <FormField form={first} name="email" label="Email address">
            {(field) => <Input {...field} type="email" autoComplete="email" />}
          </FormField>
        </>
      ),
    }),
    wizardStep({
      id: 'adres',
      title: 'Address',
      form: second,
      errorSummary: {
        title,
        fields: [
          { name: 'street', label: 'Street and house number' },
          { name: 'postcode', label: 'Postcode' },
          { name: 'city', label: 'City' },
        ],
      },
      content: (
        <>
          <FormField form={second} name="street" label="Street and house number">
            {(field) => <Input {...field} autoComplete="street-address" />}
          </FormField>
          <FormField form={second} name="postcode" label="Postcode" description="For example 1234 AB.">
            {(field) => <Input {...field} autoComplete="postal-code" />}
          </FormField>
          <FormField form={second} name="city" label="City">
            {(field) => <Input {...field} autoComplete="address-level2" />}
          </FormField>
        </>
      ),
    }),
    wizardStep({
      id: 'controleren',
      title: 'Review',
      form: third,
      errorSummary: { title, fields: [{ name: 'confirmed', label: 'I confirm that these details are correct.' }] },
      content: (
        <>
          <DescriptionList
            items={[
              { id: 'name', term: 'Name', value: details.name },
              { id: 'email', term: 'Email address', value: details.email },
              { id: 'street', term: 'Street and house number', value: place.street },
              { id: 'postcode', term: 'Postcode', value: place.postcode },
              { id: 'city', term: 'City', value: place.city },
            ]}
          />
          <FormCheckboxField form={third} name="confirmed" label="I confirm that these details are correct." />
        </>
      ),
    }),
  ];
  const forms = [first, second, third] as const;
  return {
    steps,
    dirty: forms.some((form) => form.formState.isDirty),
    busy: third.formState.isSubmitting,
    reset: () => {
      for (const form of forms) form.reset();
    },
  };
}

// `send` stands for the server request of a real app; the catalogue succeeds at once, a test passes a deferred promise
// to see the busy state and the guard while sending (AC-15).
export function WizardExample({ send = () => Promise.resolve() }: { readonly send?: () => Promise<unknown> }) {
  const registration = useRegistrationForms();
  const [sent, setSent] = useState(false);
  const [round, setRound] = useState(0);
  const success = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (sent) success.current?.focus();
  }, [sent]);
  return (
    <Section
      id="example-wizard"
      title="Multi-step form"
      description="Multi-step input with progress, validation per step and going back without losing data."
      framed
    >
      <p>Fill in three steps; Previous keeps your input. This example stores nothing outside the browser.</p>
      {sent ? (
        <div ref={success} tabIndex={-1} className="flex flex-col items-start gap-4">
          <Notice tone="success">Registration sent. This example stores nothing.</Notice>
          <Button
            variant="outline"
            onClick={() => {
              registration.reset();
              setRound((value) => value + 1);
              setSent(false);
            }}
          >
            New registration
          </Button>
        </div>
      ) : (
        <Wizard
          key={round}
          label="Registration progress"
          headingLevel={3}
          steps={registration.steps}
          onSubmit={async () => {
            await send();
            setSent(true);
          }}
        />
      )}
      <NavLink href={accountPaths.accounts}>Back to accounts</NavLink>
      <UnsavedChangesGuard
        when={!sent && registration.dirty}
        busy={registration.busy}
        title="Leave page?"
        description="You have unsaved changes. They are lost when you leave."
        discardLabel="Discard changes and leave"
      />
    </Section>
  );
}
