import { DescriptionList, RelativeTime, Section, type DescriptionItem } from '#web/ui/kit.ts';

// Fixed reference time, so the catalogue always shows the same texts (spec relatieve-tijd).
const NOW = new Date('2026-11-13T10:00:00Z');

const examples: readonly (readonly [string, string])[] = [
  ['Just now', '2026-11-13T09:59:30Z'],
  ['Minutes ago', '2026-11-13T09:57:00Z'],
  ['Today', '2026-11-13T07:00:00Z'],
  ['Yesterday', '2026-11-12T09:00:00Z'],
  ['Last week', '2026-11-05T10:00:00Z'],
  ['Months ago', '2026-08-13T10:00:00Z'],
  ['Years ago', '2023-11-13T10:00:00Z'],
  ['Tomorrow', '2026-11-14T10:00:00Z'],
  ['In 2 weeks', '2026-11-27T10:00:00Z'],
];

const items: readonly DescriptionItem[] = examples.map(([term, iso]) => ({
  id: iso,
  term,
  value: <RelativeTime iso={iso} now={NOW} />,
}));

export function RelativeTimeSection() {
  return (
    <Section
      id="example-relative-time"
      title="RelativeTime"
      description="A moment relative to now, with the full date for screen readers and as a tooltip."
      framed
    >
      <DescriptionList items={items} />
    </Section>
  );
}
