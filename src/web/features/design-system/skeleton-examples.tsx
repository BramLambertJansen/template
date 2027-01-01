import { useState, type ReactNode } from 'react';
import { AsyncView, Avatar, Button, DataTable, Inline, List, ListItem, Section, Skeleton } from '#web/ui/kit.ts';
import { useSlowExampleQuery } from './queries.ts';

interface Shape {
  readonly name: string;
  readonly skeleton: ReactNode;
  readonly real: (people: readonly string[]) => ReactNode;
}

// The real content is as high as its skeleton, so the example shows that nothing jumps.
const LIST: Shape = {
  name: 'list',
  skeleton: <Skeleton shape="list" />,
  real: (people) => (
    <List>
      {people.map((name) => (
        <ListItem key={name} leading={<Avatar name={name} decorative />} title={name} description="Member" />
      ))}
    </List>
  ),
};
const TABLE: Shape = {
  name: 'table',
  skeleton: <Skeleton shape="table" columns={1} />,
  real: (people) => (
    <DataTable
      label="People"
      rows={people}
      getRowId={(name) => name}
      columns={[{ id: 'name', header: 'Name', cell: (name) => name }]}
    />
  ),
};

export function SkeletonSection() {
  const [{ shape, run }, setChoice] = useState({ shape: LIST, run: 0 });
  const query = useSlowExampleQuery(run);
  return (
    <Section id="example-skeleton" title="Skeleton" framed>
      <Skeleton shape="lines" />
      <Skeleton shape="card" />
      {LIST.skeleton}
      {TABLE.skeleton}
      <Inline>
        {[LIST, TABLE].map((each) => (
          <Button
            key={each.name}
            variant="outline"
            onClick={() => {
              setChoice({ shape: each, run: run + 1 });
            }}
          >
            Load {each.name}
          </Button>
        ))}
      </Inline>
      <AsyncView query={query} skeleton={shape.skeleton}>
        {shape.real}
      </AsyncView>
    </Section>
  );
}
