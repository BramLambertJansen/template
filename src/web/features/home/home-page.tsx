import { copy } from '#web/copy/ui.ts';
import { PageHeader } from '#web/ui/index.ts';

// Start page of a user (spec accountbeheer): only the title.
export function HomePage() {
  return <PageHeader title={copy.home.title} />;
}
