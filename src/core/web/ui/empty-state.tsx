import type { ReactNode } from 'react';

interface EmptyStateProps {
  readonly title: string;
  readonly description?: string;
  readonly action?: ReactNode;
}

/** @purpose Says that there are no items here yet, and offers a first step. Also: no data, blank list, placeholder, create first. */
export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <div className="surface flex flex-col items-start gap-3 rounded-card border-card-width bg-card p-6 text-card-foreground">
      <p className="font-medium">{title}</p>
      {description === undefined ? null : <p className="text-sm text-muted-foreground">{description}</p>}
      {action}
    </div>
  );
}
