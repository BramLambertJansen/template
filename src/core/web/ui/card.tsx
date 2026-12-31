import type { ComponentProps } from 'react';
import { cn } from './cn.ts';

/** @purpose Boxed surface that groups content that belongs together. Also: panel, tile, container, block. */
export function Card({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn(
        'surface flex flex-col gap-6 rounded-card border-card-width bg-card py-card-y text-card-foreground shadow-card',
        className,
      )}
      {...props}
    />
  );
}

/** @purpose Top area of a card that holds its title and description. Also: panel heading, card top. */
export function CardHeader({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('flex flex-col gap-1.5 px-6', className)} {...props} />;
}

/** @purpose Names what a card is about, as its heading. Also: panel heading, card caption. */
export function CardTitle({ className, ...props }: ComponentProps<'h2'>) {
  return <h2 className={cn('text-xl font-semibold tracking-heading', className)} {...props} />;
}

/** @purpose Muted explanation under the title of a card. Also: subtitle, panel summary, hint. */
export function CardDescription({ className, ...props }: ComponentProps<'p'>) {
  return <p className={cn('text-sm text-muted-foreground', className)} {...props} />;
}

/** @purpose Main area of a card, padded like the rest of it. Also: card body, panel content. */
export function CardContent({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('px-6', className)} {...props} />;
}

/** @purpose Bottom row of a card for its buttons or closing note. Also: card actions, panel footer. */
export function CardFooter({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('flex items-center gap-2 px-6', className)} {...props} />;
}
