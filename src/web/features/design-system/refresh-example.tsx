import { AsyncView, Button, Section } from '#web/ui/index.ts';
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
      <p>Start verversen en rond af met succes of fout. De bestaande invoer en gegevens blijven beschikbaar.</p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void query.refetch()}>Verversen</Button>
        <Button
          variant="outline"
          onClick={() => {
            finish(false);
          }}
        >
          Verversen afronden
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            finish(true);
          }}
        >
          Verversen laten mislukken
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
      title="Verversen met behoud van inhoud"
      description="Gegevens verversen terwijl de oude inhoud zichtbaar blijft."
      refresh={{
        refreshingLabel: 'Gegevens verversen…',
        staleLabel: 'De getoonde gegevens zijn mogelijk verouderd.',
      }}
    />
  );
}

// The default without `refresh`: only a failure shows something.
export function RefreshErrorExample() {
  return (
    <RefreshDemo
      id="example-refresh-error"
      title="Mislukte verversing op de achtergrond"
      description="De standaard van AsyncView: de inhoud blijft staan, met een melding erboven."
    />
  );
}
