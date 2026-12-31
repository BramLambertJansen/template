import { tableTotal } from '#core/shared/table-search.ts';
import { PagedView, Section } from '#web/ui/kit.ts';

const result = { page: 1, pageSize: 4, total: tableTotal.parse({ count: 0, more: false }) };

export function PagedViewExample() {
  return (
    <Section id="example-paged-view" title="PagedView" description="Page numbers under a table or blocks." framed>
      <PagedView label="Example rows" result={result} busy={false}>
        {null}
      </PagedView>
    </Section>
  );
}
