import { Card, CardContent, CardHeader } from './card.tsx';
import { cn } from './cn.ts';
import { List, ListItem } from './list.tsx';
import { TableBody, TableCell, TableHead, TableHeader, TableRow, tableFrame } from './table.tsx';

export type SkeletonProps =
  | { readonly shape?: 'lines' | 'list' | 'card'; readonly rows?: number }
  | {
      readonly shape: 'table';
      readonly columns: number;
      readonly rows?: number;
      // As DataTable: on a phone every row is a card, with `values` lines under its title.
      readonly cards?: boolean;
      readonly values?: number;
    };

// Widths that differ per row in a fixed pattern: every render is the same.
const WIDTHS = ['w-full', 'w-3/4', 'w-11/12', 'w-2/3', 'w-5/6'];

const numbers = (length: number) => Array.from({ length }, (_, index) => index);

// Plain functions, not components: they are parts of this one picture.
const bar = (className: string, round = false) => (
  <div data-skeleton-bar="" data-round={round ? '' : undefined} className={cn('skeleton-bar', className)} />
);

const line = (index: number) => bar(cn('h-3', WIDTHS[index % WIDTHS.length]));

// A line of text as high as the real one, with a bar in it.
const textLine = (size: string) => <div className="flex h-lh items-center">{bar(size)}</div>;

function table({ columns, rows = 3, cards = true, values = columns - 1 }: Extract<SkeletonProps, { shape: 'table' }>) {
  return (
    <div aria-hidden="true" className={cn(tableFrame, 'overflow-hidden', cards && 'phone-cards:table-cards')}>
      <table className="w-full table-fixed text-sm">
        <TableHeader>
          <TableRow>
            {numbers(columns).map((column) => (
              <TableHead key={column}>{bar('h-3 w-1/2')}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {numbers(rows).map((row) => (
            <TableRow key={row}>
              {numbers(columns).map((column) => (
                <TableCell
                  key={column}
                  // The first is the title of the card; a value has no name here.
                  label={column > 0 && column <= values ? '' : undefined}
                  data-card-hidden={column > values ? '' : undefined}
                >
                  {/* As high as a control: in a compact table the buttons decide the height of a real row. A value
                      on a card is one line of text. */}
                  <div
                    className={cn(
                      'flex min-h-control items-center',
                      column > 0 && 'phone-cards:h-lh phone-cards:min-h-0',
                    )}
                  >
                    {line(row + column)}
                  </div>
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </table>
    </div>
  );
}

function list(rows: number) {
  return (
    <div aria-hidden="true">
      <List>
        {numbers(rows).map((row) => (
          <ListItem
            key={row}
            leading={bar('size-9', true)}
            title={textLine(row % 2 === 0 ? 'h-3 w-1/2' : 'h-3 w-2/3')}
            description={textLine(row % 2 === 0 ? 'h-3 w-3/4' : 'h-3 w-1/2')}
            actions={bar('h-3 w-12')}
          />
        ))}
      </List>
    </div>
  );
}

/** @purpose Gray rows as a placeholder. Also: shimmer. */
export function Skeleton(props: SkeletonProps) {
  if (props.shape === 'table') return table(props);
  const rows = props.rows ?? 3;
  if (props.shape === 'list') return list(rows);
  const lines = numbers(rows).map((row) => <div key={row}>{line(row)}</div>);
  if (props.shape === 'card') {
    return (
      <Card aria-hidden="true">
        {/* The size of CardTitle, so the title takes the same room. */}
        <CardHeader className="text-xl">{textLine('h-5 w-2/5')}</CardHeader>
        <CardContent className="flex flex-col gap-3">{lines}</CardContent>
      </Card>
    );
  }
  return (
    <div aria-hidden="true" className="flex flex-col gap-3">
      {lines}
    </div>
  );
}
