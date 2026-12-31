import { useState } from 'react';
import {
  Accordion,
  Button,
  Field,
  Input,
  Section,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#web/ui/kit.ts';
import { exampleTarget, type ExampleTarget } from './example-targets.ts';
import { sectionLabel } from './sections.ts';
import { components, type ComponentMetadata } from '#web/ui/component-metadata.ts';

const LIST_ID = 'alle-componenten';

// Searches on what the list shows, name, purpose and variants; source path and import name are not on the page
// (designsystem-toolbox/AC-9, AC-10).
function matches(item: ComponentMetadata, query: string): boolean {
  return `${item.name} ${item.purpose ?? ''} ${Object.entries(item.variants)
    .flatMap(([name, values]) => [name, ...values])
    .join(' ')}`
    .toLocaleLowerCase('en')
    .includes(query);
}

// Search in the source index (ADR 0048). The list is closed by default and opens as soon as there is a search
// (spec designsystem-toolbox/AC-4); Show opens the tab of the example and puts the focus there (AC-3).
export function ComponentIndex({
  search,
  onSearchChange,
  onShow,
}: {
  readonly search: string;
  readonly onSearchChange: (value: string) => void;
  readonly onShow: (target: ExampleTarget) => void;
}) {
  const [open, setOpen] = useState(search.trim() !== '');
  const query = search.trim().toLocaleLowerCase('en');
  const items = components.filter((item) => matches(item, query));
  return (
    <Section title="Component index">
      <p>Find a component by name, variant or what it is for. Show opens the right tab and jumps to the example.</p>
      <Field id="component-search" label="Search components">
        <Input
          id="component-search"
          value={search}
          onChange={(event) => {
            if (event.target.value.trim() !== '') setOpen(true);
            onSearchChange(event.target.value);
          }}
        />
      </Field>
      <p role="status">
        {items.length} of {components.length} components
      </p>
      <Accordion
        mode="multiple"
        headingLevel={3}
        value={open ? [LIST_ID] : []}
        onValueChange={(value) => {
          setOpen(value.includes(LIST_ID));
        }}
        items={[
          { id: LIST_ID, title: 'List of all components', content: <IndexTable items={items} onShow={onShow} /> },
        ]}
      />
    </Section>
  );
}

function IndexTable({
  items,
  onShow,
}: {
  readonly items: readonly ComponentMetadata[];
  readonly onShow: (target: ExampleTarget) => void;
}) {
  return (
    <Table label="Available UI components">
      <TableHeader>
        <TableRow>
          <TableHead>Component</TableHead>
          <TableHead>Tab</TableHead>
          <TableHead>What it is for</TableHead>
          <TableHead>Variants</TableHead>
          <TableHead>Example</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((item) => {
          const target = exampleTarget(item.name);
          return (
            <TableRow key={`${item.source}:${item.name}`}>
              <TableCell>{item.name}</TableCell>
              <TableCell>{target === undefined ? '—' : sectionLabel(target.section)}</TableCell>
              <TableCell wrap>{item.purpose ?? '—'}</TableCell>
              <TableCell>
                {Object.entries(item.variants)
                  .map(([name, values]) => `${name}: ${values.join(', ')}`)
                  .join('; ') || '—'}
              </TableCell>
              <TableCell>
                <ExampleLocation name={item.name} target={target} onShow={onShow} />
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

function ExampleLocation({
  name,
  target,
  onShow,
}: {
  readonly name: string;
  readonly target: ExampleTarget | undefined;
  readonly onShow: (target: ExampleTarget) => void;
}) {
  if (target === undefined) return <p>Example location missing.</p>;
  return (
    <div className="flex flex-col gap-2">
      <Button
        variant="outline"
        aria-controls={target.id}
        onClick={() => {
          onShow(target);
        }}
      >
        Show {name}
      </Button>
      <p>{target.text}</p>
    </div>
  );
}
