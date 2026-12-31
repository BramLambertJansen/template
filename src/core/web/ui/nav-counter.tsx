import type { ReactNode } from 'react';
import { cn } from './cn.ts';

// The counter of a menu item (spec schillen, part C): `label` says what is counted and is part of the accessible name of
// the link; a value of 0 or less shows nothing, above 99 it shows "99+" while `label` keeps the real number. A plain
// function, like those of shell-menu.tsx: the menus are the components in the catalogue.
export interface NavCounter {
  readonly value: number;
  readonly label: string;
}

const HIGHEST = 99;

// At the end of a row; on the corner of the icon in a collapsed column, without covering it and inside the column.
const PLACE = {
  end: 'ms-auto bg-secondary text-secondary-foreground',
  corner: 'absolute start-1/2 top-0 px-1 bg-warning text-warning-foreground',
} as const;

export function navCounter(counter: NavCounter | undefined, place: keyof typeof PLACE = 'end'): ReactNode {
  if (counter === undefined || counter.value <= 0) return null;
  return (
    <>
      {/* The space keeps the words of the name apart. */}{' '}
      <span
        aria-hidden="true"
        data-nav-counter=""
        className={cn(
          'inline-flex min-w-6 shrink-0 justify-center rounded-badge px-1.5 text-sm font-medium tabular-nums',
          PLACE[place],
        )}
      >
        {counter.value > HIGHEST ? `${String(HIGHEST)}+` : counter.value}
      </span>
      <span className="sr-only">{counter.label}</span>
    </>
  );
}
