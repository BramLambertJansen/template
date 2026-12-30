import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from './cn.ts';
import { gapVariants } from './stack.tsx';

// Horizontal row that wraps to the next line on narrow screens.
const inlineVariants = cva('flex flex-row flex-wrap', {
  variants: {
    gap: gapVariants,
    align: { start: 'items-start', center: 'items-center', baseline: 'items-baseline' },
    justify: { start: 'justify-start', between: 'justify-between', end: 'justify-end' },
  },
  defaultVariants: { gap: 'sm', align: 'center', justify: 'start' },
});

export type InlineProps = ComponentProps<'div'> & VariantProps<typeof inlineVariants>;

/** @purpose Puts children next to each other and wraps them. Also: row, horizontal layout, button group, toolbar. */
export function Inline({ gap, align, justify, className, ...props }: InlineProps) {
  return <div className={cn(inlineVariants({ gap, align, justify }), className)} {...props} />;
}
