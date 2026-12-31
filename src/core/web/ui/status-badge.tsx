import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from './cn.ts';

const badgeVariants = cva('inline-flex items-center rounded-badge px-2.5 py-1 text-sm font-badge', {
  variants: {
    tone: {
      neutral: 'bg-secondary text-secondary-foreground',
      accent: 'bg-accent text-accent-foreground',
      destructive: 'soft-destructive',
      success: 'soft-success',
      warning: 'soft-warning',
    },
  },
  defaultVariants: { tone: 'neutral' },
});

export type StatusBadgeProps = ComponentProps<'span'> & VariantProps<typeof badgeVariants>;

/** @purpose Small coloured pill that shows the status of an item. Also: tag, chip, label, state, record flag. */
export function StatusBadge({ tone, className, ...props }: StatusBadgeProps) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}
