import type { ReactNode } from 'react';
import { assert } from '#core/shared/assert.ts';

export interface ActionRowProps {
  readonly title: string;
  readonly onPress: () => void;
  readonly id?: string;
  // Decorative: a screen reader takes the name from the title and what follows.
  readonly leading?: ReactNode;
  readonly description?: string;
  // At the end of the row, on one line: an amount.
  readonly trailing?: ReactNode;
  // How often it is chosen: a pill, and countLabel in words for the accessible name.
  readonly count?: number;
  readonly countLabel?: string;
  // Dimmed, still reachable, and a press does nothing; the description says why.
  readonly unavailable?: boolean;
}

// A second control never sits inside it (no button in a button): it stands beside the row.
/** @purpose A whole row that is one button, to add or choose something. Also: tappable list item, option row, product tile. */
export function ActionRow(props: ActionRowProps) {
  const { title, onPress, id, leading, description, trailing, count = 0, countLabel, unavailable = false } = props;
  assert(title.trim() !== '', 'ActionRow needs a title');
  assert(Number.isSafeInteger(count) && count >= 0, 'ActionRow needs a count of 0 or more');
  assert(count === 0 || (countLabel ?? '').trim() !== '', 'ActionRow needs the count in words');
  return (
    <button
      type="button"
      id={id}
      aria-disabled={unavailable ? true : undefined}
      onClick={unavailable ? undefined : onPress}
      className={
        'group surface flex min-h-control w-full min-w-0 items-center gap-3 rounded-card border-card-width bg-card p-3 ' +
        'pe-4 text-start text-card-foreground large-text:flex-wrap transition-button hover:bg-row-hover ' +
        'motion-safe:active:scale-98 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ' +
        'focus-visible:ring-offset-2 focus-visible:ring-offset-background aria-disabled:cursor-not-allowed ' +
        'aria-disabled:row-unavailable aria-disabled:active:scale-100 forced-colors:border'
      }
    >
      {leading === undefined ? null : (
        <span aria-hidden="true" className="flex shrink-0 large-text:hidden group-aria-disabled:grayscale">
          {leading}
        </span>
      )}
      {/* With large text on a phone the words get the whole row, and the amount and the count go below them. */}
      <span className="flex min-w-0 flex-1 flex-col break-words large-text:basis-full">
        <span className="text-base font-medium">{title}</span>
        {description === undefined ? null : <span className="text-sm text-muted-foreground">{description}</span>}
      </span>
      {trailing === undefined ? null : <span className="shrink-0 text-base whitespace-nowrap">{trailing}</span>}
      {count === 0 ? null : (
        <>
          <span
            aria-hidden="true"
            className="inline-flex size-7 shrink-0 items-center justify-center rounded-badge bg-primary text-sm font-semibold text-primary-foreground forced-colors:border"
          >
            {count}
          </span>
          <span className="sr-only">{countLabel}</span>
        </>
      )}
    </button>
  );
}
