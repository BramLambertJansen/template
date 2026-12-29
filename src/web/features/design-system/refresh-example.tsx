import { AsyncView, Button, Section } from '#web/ui/kit.ts';
import { useRefreshExampleQuery } from './queries.ts';

interface RefreshDemoProps {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly refresh?: { readonly refreshingLabel: string; readonly staleLabel: string };
}

function RefreshDemo({ id, title, description, refresh }: RefreshDemoProps) {
  const { query, finish } = useRefreshExampleQuery();
  return (
    <Section id={id} title={title} description={description} framed>
      <p>Start a refresh and finish it with success or failure. The existing input and data stay available.</p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void query.refetch()}>Refresh</Button>
        <Button
          variant="outline"
          onClick={() => {
            finish(false);
          }}
        >
          Finish refreshing
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            finish(true);
          }}
        >
          Let refreshing fail
        </Button>
      </div>
      <AsyncView query={query} {...(refresh === undefined ? {} : { refresh })}>
        {(data) => (
          <ul>
            {data.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        )}
      </AsyncView>
    </Section>
  );
}

export function RefreshExample() {
  return (
    <RefreshDemo
      id="example-refresh"
      title="Refresh that keeps the content"
      description="Refresh data while the old content stays visible."
      refresh={{
        refreshingLabel: 'Refreshing data…',
        staleLabel: 'The data shown may be out of date.',
      }}
    />
  );
}

// The default without `refresh`: only a failure shows something.
export function RefreshErrorExample() {
  return (
    <RefreshDemo
      id="example-refresh-error"
      title="Failed background refresh"
      description="The AsyncView default: the content stays, with a notice above it."
    />
  );
}
