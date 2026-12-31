import type { ComponentProps } from 'react';
import { cn } from './cn.ts';

// Border with 3:1 contrast (--input), 44 px high, focus ring; aria-invalid colours the border (Form/FormField sets it).
export const inputBase =
  'flex min-h-control w-full rounded-control border-control border-input bg-control px-control-x text-base text-control ' +
  'placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ' +
  'focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 ' +
  'enabled:hover:border-foreground aria-[invalid=true]:border-destructive aria-[invalid=true]:enabled:hover:border-destructive';

// Variant for type="file" (spec bestandsopslag, OV-11): only the button inside the field gets the style of a secondary
// button; focus ring, border and aria-invalid stay those of the field. No drag-and-drop.
export const inputFileButton =
  'items-center py-1 file:me-3 file:cursor-pointer file:rounded-control file:border-none file:bg-secondary ' +
  'file:px-control-x file:py-1 file:text-sm file:font-medium file:text-secondary-foreground';

/** @purpose One line box for typing text, a number, an email or a file. Also: text field, textbox, upload, search field. */
export function Input({ className, type = 'text', ...props }: ComponentProps<'input'>) {
  return (
    <input type={type} className={cn(inputBase, type === 'file' ? inputFileButton : undefined, className)} {...props} />
  );
}
