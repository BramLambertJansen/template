import { useId, type ReactNode } from 'react';
import { Heading } from './heading.tsx';
import { Text } from './text.tsx';

interface SectionProps {
  readonly title: string;
  readonly id?: string;
  readonly children: ReactNode;
  // By default a region with the title as its name. Off if the content itself already is a region with that name (a
  // Table with a label): otherwise two regions with the same name sit side by side.
  readonly landmark?: boolean;
  // One sentence under the title, for example what you use a part for (spec designsystem-toolbox).
  readonly description?: string;
  // The content in a framed area, so an example does not read as part of the page (spec designsystem-toolbox).
  readonly framed?: boolean;
}

// A section with an h2 as title and accessible name (role region), for example per part of the catalogue.
// Id via useId: a title with spaces ("Form, Field en Input") as id is read by aria-labelledby as multiple ids.
/** @purpose Part of a page under its own heading, optionally framed. Also: group, region, block, chapter. */
export function Section({ title, children, landmark = true, id: targetId, description, framed = false }: SectionProps) {
  const id = useId();
  return (
    <section
      id={targetId}
      tabIndex={targetId === undefined ? undefined : -1}
      {...(landmark ? { 'aria-labelledby': id } : {})}
      className="flex flex-col gap-4"
    >
      {description === undefined ? (
        <Heading level={2} id={id}>
          {title}
        </Heading>
      ) : (
        <div className="flex flex-col gap-1">
          <Heading level={2} id={id}>
            {title}
          </Heading>
          <Text tone="muted">{description}</Text>
        </div>
      )}
      {framed ? (
        <div className="surface flex min-w-0 flex-col gap-4 rounded-card border-card-width bg-card p-6 text-card-foreground">
          {children}
        </div>
      ) : (
        children
      )}
    </section>
  );
}
