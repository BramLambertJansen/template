import type { ReactNode } from 'react';

export interface ListProps {
  readonly children: ReactNode;
  readonly 'aria-label'?: string;
}
/** @purpose Vertical list of items with dividers between them. Also: rows, collection, records without columns, feed. */
export function List({ children, ...props }: ListProps) {
  return (
    <ul
      {...props}
      className="surface flex min-w-0 flex-col divide-y rounded-card border-card-width bg-card text-card-foreground"
    >
      {children}
    </ul>
  );
}
export interface ListItemProps {
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly leading?: ReactNode;
  readonly actions?: ReactNode;
}
/** @purpose One entry of a list with a title, description, icon and buttons. Also: row, record line. */
export function ListItem({ title, description, leading, actions }: ListItemProps) {
  return (
    <li className="flex min-w-0 flex-wrap items-center gap-3 px-6 py-4">
      {leading === undefined ? null : (
        <span aria-hidden="true" className="shrink-0">
          {leading}
        </span>
      )}
      <div className="min-w-0 flex-1 break-words">
        <div className="text-sm font-medium text-foreground">{title}</div>
        {description === undefined ? null : <div className="text-sm text-muted-foreground">{description}</div>}
      </div>
      {actions === undefined ? null : <div className="flex max-w-full flex-wrap gap-2">{actions}</div>}
    </li>
  );
}
