import { cva, type VariantProps } from 'class-variance-authority';
import { createElement, type HTMLAttributes } from 'react';
import { cn } from './cn.ts';

// Body text: size, tone and weight from the recipe, so features/ needs no typography or colour classes.
const textVariants = cva('', {
  variants: {
    size: { sm: 'text-sm', base: 'text-base' },
    tone: { default: 'text-foreground', muted: 'text-muted-foreground' },
    weight: { normal: 'font-normal', medium: 'font-medium' },
  },
  defaultVariants: { size: 'base', tone: 'default', weight: 'normal' },
});

export type TextProps = HTMLAttributes<HTMLElement> &
  VariantProps<typeof textVariants> & { readonly as?: 'p' | 'span' | 'div' };

/** @purpose Paragraph or inline text in the sizes and tones of the theme. Also: typography, body copy, muted, caption. */
export function Text({ as = 'p', size, tone, weight, className, ...props }: TextProps) {
  return createElement(as, { ...props, className: cn(textVariants({ size, tone, weight }), className) });
}
