import { AsyncView, Button, Section } from '#web/ui/index.ts';
import { useNextPageExampleQuery } from './queries.ts';

// Spec web-kit-correctheid: "Meer laden" fails the first time; the loaded rows stay and "Opnieuw proberen" fetches
// only the next page.
export function NextPageExample() {
  const query = useNextPageExampleQuery();
  return (
    <Section
      id="example-next-page"
      title="Mislukte volgende pagina"
      description="Meer laden faalt de eerste keer; de geladen rijen blijven staan."
      framed
    >
      <AsyncView query={query}>
        {(data) => (
          <div className="flex flex-col items-start gap-2">
            <ul>
              {data.pages
                .flatMap((page) => page.items)
                .map((item) => (
                  <li key={item}>{item}</li>
                ))}
            </ul>
            {query.hasNextPage ? (
              <Button variant="outline" busy={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
                Meer laden
              </Button>
            ) : null}
          </div>
        )}
      </AsyncView>
    </Section>
  );
}
