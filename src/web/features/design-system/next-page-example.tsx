import { AsyncView, Button, Section } from '#web/ui/kit.ts';
import { useNextPageExampleQuery } from './queries.ts';

// Spec web-kit-correctheid: "Load more" fails the first time; the loaded rows stay and "Try again" fetches
// only the next page.
export function NextPageExample() {
  const query = useNextPageExampleQuery();
  return (
    <Section
      id="example-next-page"
      title="Failed next page"
      description="Load more fails the first time; the loaded rows stay."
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
                Load more
              </Button>
            ) : null}
          </div>
        )}
      </AsyncView>
    </Section>
  );
}
