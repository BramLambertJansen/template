import type { ComponentProps, Ref } from 'react';
import { cn } from './cn.ts';

// The frame of a table, shared with the table of Skeleton.
export const tableFrame = 'surface relative w-full rounded-card border-card-width bg-card text-card-foreground';

// Table (spec accountbeheer). The wrapper scrolls horizontally itself, so the page does not get wider at 375 px.
// relative: otherwise an absolute element (sr-only column header) attaches to the page and sticks out of view.
// Scrollable with the keyboard (WCAG 2.1.1, axe scrollable-region-focusable): the wrapper is focusable and has a name.
// regionRef: whoever wants to move the focus to the table puts it on this wrapper; only it carries the name and focus
// ring (spec accountbeheer-uitbreiding, focus after revoking).
// cards: on a phone the rows are cards (utility table-cards). The parts write out their role, as a browser may drop the
// meaning of a table that has another display.
/** @purpose Plain grid of rows and columns that scrolls sideways on narrow screens. Also: tabular data, spreadsheet view. */
export function Table({
  className,
  label,
  regionRef,
  cards = false,
  ...props
}: ComponentProps<'table'> & {
  readonly label: string;
  readonly regionRef?: Ref<HTMLDivElement> | undefined;
  readonly cards?: boolean;
}) {
  return (
    <div
      ref={regionRef}
      role="region"
      aria-label={label}
      tabIndex={0}
      className={cn(
        tableFrame,
        'overflow-x-auto focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
        cards && 'phone-cards:table-cards',
      )}
    >
      <table role="table" className={cn('w-full caption-bottom text-sm', className)} {...props} />
    </div>
  );
}

/** @purpose Group of the column heading rows at the top of a table. Also: thead. */
export function TableHeader({ className, ...props }: ComponentProps<'thead'>) {
  return <thead role="rowgroup" className={cn('bg-table-header [&_tr]:border-table-row', className)} {...props} />;
}

/** @purpose Group of the data rows of a table. Also: tbody. */
export function TableBody({ className, ...props }: ComponentProps<'tbody'>) {
  return (
    <tbody
      role="rowgroup"
      className={cn('[&_tr]:hover:bg-row-hover [&_tr:last-child]:border-0', className)}
      {...props}
    />
  );
}

/** @purpose One horizontal line of cells in a table. Also: tr, record. */
export function TableRow({ className, ...props }: ComponentProps<'tr'>) {
  return <tr role="row" className={cn('border-table-row', className)} {...props} />;
}

/** @purpose Heading cell that names one column of a table. Also: th, column title. */
export function TableHead({ className, ...props }: ComponentProps<'th'>) {
  return (
    <th
      scope="col"
      role={props.scope === 'row' ? 'rowheader' : 'columnheader'}
      className={cn(
        'h-13 px-3 text-left align-middle font-semibold whitespace-nowrap text-table-header first:ps-6 last:pe-6',
        className,
      )}
      {...props}
    />
  );
}

// `wrap` is for a sentence: it breaks over lines instead of pushing the next columns out of view.
// label: the column name, drawn before the value on a card.
/** @purpose One value in a row and column of a table. Also: td, field. */
export function TableCell({
  className,
  wrap = false,
  label,
  ...props
}: ComponentProps<'td'> & { readonly wrap?: boolean; readonly label?: string | undefined }) {
  return (
    <td
      role="cell"
      data-label={label}
      className={cn(
        'h-table-row px-3 py-table-cell-y align-middle first:ps-6 last:pe-6',
        wrap ? 'min-w-64' : 'whitespace-nowrap',
        className,
      )}
      {...props}
    />
  );
}
