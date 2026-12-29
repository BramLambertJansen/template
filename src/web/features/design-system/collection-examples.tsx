import { Bell } from 'lucide-react';
import { useState } from 'react';
import { Accordion, Button, DescriptionList, Field, Input, List, ListItem, Section } from '#web/ui/kit.ts';

const items = [
  {
    id: 'general',
    title: 'General',
    content: (
      <Field id="accordion-name" label="Name">
        <Input id="accordion-name" />
      </Field>
    ),
  },
  { id: 'notifications', title: 'Notifications', content: 'Example content.' },
  { id: 'disabled', title: 'Disabled', content: 'Example content.', disabled: true },
];
const metadata = [
  { id: 'name', term: 'Name', value: 'Anna de Vries' },
  { id: 'role', term: 'Role', value: 'Administrator' },
];

export function CollectionExamples() {
  const [open, setOpen] = useState<readonly string[]>(['notifications']);
  const [done, setDone] = useState(false);
  return (
    <>
      <Section id="example-accordion" title="Accordion" description="Expand and collapse secondary content." framed>
        <p>Single: one section at a time; the first one is open. Closed content is kept.</p>
        <Accordion mode="single" defaultValue={['general']} items={items} />
        <p>Multiple: the parent controls the open sections. Cancel closes them all.</p>
        <Accordion
          mode="multiple"
          value={open}
          onValueChange={setOpen}
          items={[
            { id: 'general', title: 'General', content: 'Example content.' },
            { id: 'notifications', title: 'Notifications', content: 'Example content.' },
            { id: 'disabled', title: 'Disabled', content: 'Example content.', disabled: true },
          ]}
        />
        <Button
          variant="outline"
          onClick={() => {
            setOpen([]);
          }}
        >
          Cancel
        </Button>
      </Section>
      <Section id="example-list" title="List" description="Items below each other, each with its own action." framed>
        <List aria-label="Users">
          <ListItem
            title="Anna de Vries"
            description="User"
            leading={<Bell />}
            actions={
              <Button
                variant="outline"
                aria-label="View Anna de Vries"
                onClick={() => {
                  setDone(true);
                }}
              >
                View
              </Button>
            }
          />
          <ListItem title="Bert Jansen" description="User" />
          <ListItem title={'Anna de Vries '.repeat(12)} description={'User'.repeat(40)} />
        </List>
        <p>An empty list leaves the choice of an empty message to the screen.</p>
        <List aria-label="Empty list">{null}</List>
        {done ? <p role="status">Anna de Vries</p> : null}
      </Section>
      <Section
        id="example-description-list"
        title="DescriptionList"
        description="Properties of one item: term and value."
        framed
      >
        <DescriptionList items={metadata} />
        <DescriptionList items={[{ id: 'long', term: 'Name'.repeat(20), value: 'Anna de Vries '.repeat(15) }]} />
        <DescriptionList items={[]} />
      </Section>
    </>
  );
}
