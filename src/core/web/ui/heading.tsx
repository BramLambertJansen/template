import { cva } from 'class-variance-authority';
import { createElement, type ReactNode } from 'react';
import { cn } from './cn.ts';

// Heading within a screen. No level 1: the only h1 is PageTitle (also sets the page title and gets the focus after
// navigation).
const headingVariants = cva('font-semibold', {
  variants: { level: { 2: 'text-xl tracking-heading', 3: 'text-lg', 4: 'text-base' } },
});

export interface HeadingProps {
  readonly level: 2 | 3 | 4;
  readonly id?: string;
  readonly className?: string;
  readonly children: ReactNode;
}

/** @purpose Title of a part of a page at level two to four, in the matching size. Also: h2, h3, subtitle. */
export function Heading({ level, id, className, children }: HeadingProps) {
  return createElement(`h${String(level)}`, { id, className: cn(headingVariants({ level }), className) }, children);
}
