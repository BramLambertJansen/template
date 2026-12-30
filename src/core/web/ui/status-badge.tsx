import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from './cn.ts';

const badgeVariants = cva('inline-flex items-center rounded-badge px-2 py-1 text-sm font-badge', {
  variants: {
    tone: {
      neutral: 'bg-muted text-muted-foreground',
      accent: 'bg-accent text-accent-foreground',
      destructive: 'bg-destructive text-destructive-foreground',
      success: 'bg-success text-success-foreground',
      warning: 'bg-warning text-warning-foreground',
    },
  },
  defaultVariants: { tone: 'neutral' },
});

export type StatusBadgeProps = ComponentProps<'span'> & VariantProps<typeof badgeVariants>;

/** @purpose Small coloured pill that shows the status of an item. Also: tag, chip, label, state, record flag. */
export function StatusBadge({ tone, className, ...props }: StatusBadgeProps) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}
