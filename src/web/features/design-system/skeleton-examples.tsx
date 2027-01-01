import { useState, type ReactNode } from 'react';
import {
  AsyncView,
  Button,
  Card,
  CardContent,
  DataTable,
  Field,
  List,
  ListItem,
  Section,
  Select,
  Skeleton,
} from '#web/ui/kit.ts';
import { useSlowExampleQuery } from './queries.ts';

interface Shape {
  readonly value: string;
  readonly label: string;
  readonly skeleton: ReactNode;
  readonly real: (people: readonly string[]) => ReactNode;
}

const text = (people: readonly string[]) => <p>{people.join()}</p>;

const SHAPES: readonly Shape[] = [
  { value: 'lines', label: 'Lines', skeleton: <Skeleton shape="lines" />, real: text },
  {
    value: 'list',
    label: 'List',
    skeleton: <Skeleton shape="list" />,
    real: (people) => (
      <List>
        {people.map((name) => (
          <ListItem key={name} title={name} />
        ))}
      </List>
    ),
  },
  {
    value: 'card',
    label: 'Card',
    skeleton: <Skeleton shape="card" />,
    real: (people) => (
      <Card>
        <CardContent>{text(people)}</CardContent>
      </Card>
    ),
  },
  {
    value: 'table',
    label: 'Table',
    skeleton: <Skeleton shape="table" columns={1} />,
    real: (people) => (
      <DataTable
        label="People"
        rows={people}
        getRowId={(name) => name}
        columns={[{ id: 'name', header: 'Name', cell: (name) => name }]}
      />
    ),
  },
];

function LoadingExample() {
  const [choice, setChoice] = useState({ value: 'list', run: 0 });
  const query = useSlowExampleQuery(choice.run);
  const shape = SHAPES.find((each) => each.value === choice.value);
  return (
    <div className="flex flex-col items-start gap-4">
      <Field id="skeleton-shape" label="Shape">
        <Select
          id="skeleton-shape"
          value={choice.value}
          options={SHAPES}
          onChange={(event) => {
            setChoice({ ...choice, value: event.currentTarget.value });
          }}
        />
      </Field>
      <Button
        variant="outline"
        onClick={() => {
          setChoice({ ...choice, run: choice.run + 1 });
        }}
      >
        Load slowly
      </Button>
      <div className="w-full">
        <AsyncView query={query} skeleton={shape?.skeleton}>
          {(people) => shape?.real(people)}
        </AsyncView>
      </div>
    </div>
  );
}

export function SkeletonSection() {
  return (
    <Section id="example-skeleton" title="Skeleton" framed>
      {SHAPES.map((shape) => (
        <div key={shape.value}>{shape.skeleton}</div>
      ))}
      <LoadingExample />
    </Section>
  );
}
