import { useFormat } from './ui-language.tsx';

export interface RelativeTimeProps {
  readonly iso: string;
  // Reference time; defaults to the moment of rendering. Pass it for live text or a fixed display.
  readonly now?: Date;
}

// Static at render (spec relatieve-tijd): no timer or live refresh. The full date is in the tooltip and, because
// `title` is not accessible, as hidden text for screen readers. It inherits colour and typography from the parent.
export function RelativeTime({ iso, now = new Date() }: RelativeTimeProps) {
  const format = useFormat();
  const full = format.dateTime(iso);
  return (
    <time dateTime={iso} title={full}>
      {format.relative(iso, now)}
      <span className="sr-only"> ({full})</span>
    </time>
  );
}
